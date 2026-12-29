// Runs the Lua scripts inside CoreX games.
// Scripts come from other people, so they get a closed box: no web page, no network,
// only the game objects below, and a limit on how long they can run.
const Scripts = (() => {
  const PRELUDE = `
local hget, hset, hlog = __get, __set, __log
__get, __set, __log = nil, nil, nil
local load, resume, create, yield, running = load, coroutine.resume, coroutine.create, coroutine.yield, coroutine.running
local fmt, rep = string.format, string.rep
string.rep = function(s, n, sep) if #s * n > 100000 then error('string is too long') end return rep(s, n, sep) end
string.dump = nil

local Vector3 = {}
local vm = {__metatable = 'locked'}
local function v3(x, y, z) return setmetatable({X = x or 0, Y = y or 0, Z = z or 0}, vm) end
Vector3.new = v3
Vector3.zero = v3(0, 0, 0)
Vector3.one = v3(1, 1, 1)
vm.__add = function(a, b) return v3(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
vm.__sub = function(a, b) return v3(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
vm.__unm = function(a) return v3(-a.X, -a.Y, -a.Z) end
vm.__mul = function(a, b) if type(a) == 'number' then a, b = b, a end if type(b) == 'number' then return v3(a.X * b, a.Y * b, a.Z * b) end return v3(a.X * b.X, a.Y * b.Y, a.Z * b.Z) end
vm.__div = function(a, b) if type(b) == 'number' then return v3(a.X / b, a.Y / b, a.Z / b) end return v3(a.X / b.X, a.Y / b.Y, a.Z / b.Z) end
vm.__eq = function(a, b) return a.X == b.X and a.Y == b.Y and a.Z == b.Z end
vm.__tostring = function(a) return fmt('%g, %g, %g', a.X, a.Y, a.Z) end
vm.__index = function(a, k)
  if k == 'Lerp' then return function(s, b, t) return v3(s.X + (b.X - s.X) * t, s.Y + (b.Y - s.Y) * t, s.Z + (b.Z - s.Z) * t) end end
  if k == 'Dot' then return function(s, b) return s.X * b.X + s.Y * b.Y + s.Z * b.Z end end
  if k == 'Cross' then return function(s, b) return v3(s.Y * b.Z - s.Z * b.Y, s.Z * b.X - s.X * b.Z, s.X * b.Y - s.Y * b.X) end end
  if k == 'Magnitude' then return math.sqrt(a.X * a.X + a.Y * a.Y + a.Z * a.Z) end
  if k == 'Unit' then local m = math.sqrt(a.X * a.X + a.Y * a.Y + a.Z * a.Z) if m == 0 then return v3() end return a / m end
end

local Color3 = {}
local cm = {__metatable = 'locked'}
function Color3.new(r, g, b) return setmetatable({R = r or 0, G = g or 0, B = b or 0}, cm) end
function Color3.fromRGB(r, g, b) return Color3.new((r or 0) / 255, (g or 0) / 255, (b or 0) / 255) end
cm.__index = function(_, k)
  if k == 'Lerp' then return function(a, b, t) return Color3.new(a.R + (b.R - a.R) * t, a.G + (b.G - a.G) * t, a.B + (b.B - a.B) * t) end end
end

local BRICKS = {['Bright red'] = {196, 40, 28}, ['Bright blue'] = {13, 105, 172}, ['Bright yellow'] = {245, 205, 48}, ['Bright green'] = {75, 151, 75},
  ['Bright orange'] = {218, 133, 65}, ['Bright violet'] = {107, 50, 124}, ['Hot pink'] = {255, 0, 191}, ['White'] = {242, 243, 243}, ['Black'] = {27, 42, 53}, ['Medium stone grey'] = {163, 162, 165}}
local function brick(name)
  local c = BRICKS[name] or BRICKS['Medium stone grey']
  return {Name = BRICKS[name] and name or 'Medium stone grey', Color = Color3.fromRGB(c[1], c[2], c[3])}
end
local BrickColor = {new = brick, Random = function()
  local names = {}
  for n in pairs(BRICKS) do names[#names + 1] = n end
  table.sort(names)
  return brick(names[math.random(#names)])
end}
local CFrame = {new = function(x, y, z) if type(x) == 'table' then return {Position = x} end return {Position = v3(x, y, z)} end}
local Random = {new = function() return {
  NextInteger = function(_, a, b) return math.random(a, b) end,
  NextNumber = function(_, a, b) a, b = a or 0, b or 1 return a + math.random() * (b - a) end} end}
local Enum = {KeyCode = setmetatable({}, {__index = function(_, k) return k end}),
  UserInputType = setmetatable({}, {__index = function(_, k) return k end}),
  Material = setmetatable({}, {__index = function(_, k) return string.lower(k) == 'smoothplastic' and 'smooth' or string.lower(k) end}),
  CameraMode = {LockFirstPerson = 'first', Classic = 'classic'},
  PartType = {Ball = 'ball', Block = 'block', Cylinder = 'cylinder', Wedge = 'wedge'},
  EasingStyle = setmetatable({}, {__index = function(_, k) return k end}), EasingDirection = setmetatable({}, {__index = function(_, k) return k end})}

local sleeping, clock = {}, 0
local function step(co, ...)
  local ok, delay = resume(co, ...)
  if not ok then hlog('error', delay == nil and 'script stopped' or tostring(delay)) return end
  if coroutine.status(co) == 'suspended' then sleeping[#sleeping + 1] = {co = co, at = clock + (tonumber(delay) or 0), from = clock} end
end
local task = {}
function task.spawn(f, ...) local co = create(f) step(co, ...) return co end
function task.wait(t) local from = clock yield(t or 0) return clock - from end
function task.delay(t, f, ...) local a = table.pack(...) return task.spawn(function() task.wait(t) f(table.unpack(a, 1, a.n)) end) end
task.defer = task.spawn

local function signal()
  local list = {}
  local s = {}
  function s:Connect(f)
    assert(type(f) == 'function', 'Connect needs a function')
    local c = {Connected = true}
    function c:Disconnect() c.Connected = false for i, o in ipairs(list) do if o.c == c then table.remove(list, i) break end end end
    list[#list + 1] = {f = f, c = c}
    return c
  end
  function s:Wait() local co = running() local c c = self:Connect(function(...) c:Disconnect() step(co, ...) end) return yield(math.huge) end
  local function fire(...) for _, o in ipairs({table.unpack(list)}) do if o.c.Connected then task.spawn(o.f, ...) end end end
  return s, fire
end

local parts, order, byName, fireTouched, loose = {}, {}, {}, {}, {}
local holders, localPlayerRef, childrenOfRef = {}, nil, nil
local workspace, storage

local function find(list, name) for _, o in ipairs(list) do if o.Name == name then return o end end end

local function folder(name, list, extra, props)
  local f = {}
  return setmetatable(f, {__metatable = 'locked', __tostring = function() return name end,
    __newindex = function(t, k, v) if props and props[k] then hset(0, k, v) else rawset(t, k, v) end end,
    __index = function(_, k)
      if props and props[k] then return (hget(0, k)) end
      if k == 'Name' then return name end
      if k == 'FindFirstChild' or k == 'WaitForChild' then return function(_, n) return find(list(), n) end end
      if k == 'GetChildren' then return function() return {table.unpack(list())} end end
      if extra and extra[k] then return extra[k] end
      local found = find(list(), k)
      if found then return found end
      error(tostring(k) .. ' is not a valid member of ' .. name, 2)
    end})
end

local function module(name, source, parent)
  return {Name = name, ClassName = 'ModuleScript', Parent = parent, source = source}
end

local last, made, make = 0, 0, nil
local function part(id, name)
  last = math.max(last, id)
  local touched, fire = signal()
  local p, children = {}, {}
  local gone, attributes = false, {}
  local methods = {
    SetAttribute = function(_, n, v) attributes[n] = v end,
    GetAttribute = function(_, n) return attributes[n] end,
    Destroy = function() gone = true hset(id, 'Destroy') for i, o in ipairs(order) do if o == p then table.remove(order, i) break end end byName[name] = nil end,
    FindFirstChild = function(_, n) return find(children, n) end,
    WaitForChild = function(_, n) return find(children, n) end,
    GetChildren = function() return {table.unpack(children)} end,
    Clone = function() local new = make(name) hset(last, 'Clone', id) return new end,
    IsA = function(_, c) return c == 'Part' or c == 'BasePart' end,
  }
  setmetatable(p, {__metatable = 'locked', __tostring = function() return name end,
    __index = function(_, k)
      if k == 'Name' then return name end
      if k == 'ClassName' then return 'Part' end
      if k == 'Parent' then if gone then return nil end return workspace end
      if k == 'Touched' then return touched end
      if methods[k] then return methods[k] end
      if k == 'Position' or k == 'Size' or k == 'Rotation' then return v3(hget(id, k)) end
      if k == 'Color' then return Color3.new(hget(id, k)) end
      if k == 'CFrame' then return CFrame.new(v3(hget(id, 'Position'))) end
      if k == 'BrickColor' then return {Color = Color3.new(hget(id, 'Color'))} end
      if k == 'CastShadow' or k == 'Reflectance' or k == 'CanTouch' then return (hget(id, k)) end
      if k == 'Transparency' or k == 'CanCollide' or k == 'Material' or k == 'Brightness' or k == 'Range' or k == 'Enabled' then return (hget(id, k)) end
      if k == 'Anchored' then return (hget(id, k)) end
      local child = find(children, k)
      if child then return child end
      error(tostring(k) .. ' is not a valid member of ' .. name, 2)
    end,
    __newindex = function(_, k, v)
      if k == 'Position' or k == 'Size' or k == 'Rotation' then hset(id, k, v.X, v.Y, v.Z)
      elseif k == 'Color' then hset(id, k, v.R, v.G, v.B)
      elseif k == 'BrickColor' then local c = v.Color hset(id, 'Color', c.R, c.G, c.B)
      elseif k == 'CFrame' then hset(id, 'Position', v.Position.X, v.Position.Y, v.Position.Z)
      elseif k == 'CastShadow' or k == 'Reflectance' or k == 'CanTouch' then hset(id, k, v)
      elseif k == 'Transparency' or k == 'CanCollide' or k == 'Material' or k == 'Anchored' or k == 'Brightness' or k == 'Range' or k == 'Enabled' then hset(id, k, v)
      elseif k == 'Name' then byName[name] = nil name = tostring(v) byName[name] = p
      elseif k == 'Shape' then hset(id, 'Shape', v)
      elseif k == 'Parent' then if v == nil then methods.Destroy() elseif v ~= workspace then local into = childrenOfRef(v) if into then into[#into + 1] = p end end
      else error(tostring(k) .. ' cannot be set on ' .. name, 2) end
    end})
  parts[id], fireTouched[id] = p, fire
  order[#order + 1] = p
  byName[name] = byName[name] or p
  return p, children
end

make = function(name)
  assert(made < 300, 'a game can create up to 300 parts')
  made = made + 1
  last = last + 1
  local p, children = part(last, name)
  holders[last] = {p, children}
  return p
end
local UDim2 = {new = function(a, b, c, d) return {XS = a or 0, XO = b or 0, YS = c or 0, YO = d or 0} end}
UDim2.fromScale = function(x, y) return UDim2.new(x, 0, y, 0) end
UDim2.fromOffset = function(x, y) return UDim2.new(0, x, 0, y) end
local guiCount, clicks = 0, {}
local function gui(class)
  assert(guiCount < 100, 'a game can create up to 100 UI objects')
  guiCount = guiCount + 1
  local id, values = 100000 + guiCount, {}
  local click, fire = signal()
  clicks[id] = fire
  hset(id, 'Gui', class)
  local function destroy() hset(id, 'GuiGone') end
  return setmetatable({}, {__metatable = 'locked',
    __index = function(_, k)
      if k == 'ClassName' then return class end
      if k == 'Destroy' then return destroy end
      if (k == 'Activated' or k == 'MouseButton1Click') and class == 'TextButton' then return click end
      return values[k]
    end,
    __newindex = function(_, k, v)
      values[k] = v
      if k == 'Position' or k == 'Size' then hset(id, 'Gui' .. k, v.XS, v.XO, v.YS, v.YO)
      elseif k == 'BackgroundColor3' or k == 'TextColor3' then hset(id, 'Gui' .. k, v.R, v.G, v.B)
      elseif k == 'Text' or k == 'Visible' or k == 'TextSize' or k == 'BackgroundTransparency' then hset(id, 'Gui' .. k, v) end
    end})
end
local __guiClick
function __click(id) if clicks[id] then clicks[id]() elseif __guiClick then __guiClick(id) end end

-- Other objects. Ones named "leaderstats" put their values on the leaderboard.
local playerStats
local objects = 0
local function childrenOf(target)
  if target == nil then return nil end
  if target == workspace or target == storage then return loose end
  local kids = rawget(target, 'kids')
  if kids then return kids end
  for _, held in pairs(holders) do if held[1] == target then return held[2] end end
end
childrenOfRef = childrenOf
local function adopt(thing, from, to)
  local old = childrenOf(from)
  if old then for i, o in ipairs(old) do if o == thing then table.remove(old, i) break end end end
  local new = childrenOf(to)
  if new then new[#new + 1] = thing end
end
local function object(class, defaults, extra, changed)
  assert(objects < 1000, 'a game can create up to 1,000 objects')
  objects = objects + 1
  local data, kids, attributes = {Name = class}, {}, {}
  for k, v in pairs(defaults or {}) do data[k] = v end
  local changedSignal, fireChanged = signal()
  local o = {kids = kids}
  local methods = {
    FindFirstChild = function(_, n) return find(kids, n) end,
    WaitForChild = function(_, n) return find(kids, n) end,
    FindFirstChildOfClass = function(_, c) for _, k in ipairs(kids) do if k.ClassName == c then return k end end end,
    GetChildren = function() return {table.unpack(kids)} end,
    IsA = function(_, c) return c == class end,
    SetAttribute = function(_, n, v) attributes[n] = v end,
    GetAttribute = function(_, n) return attributes[n] end,
    Destroy = function(self) local from = data.Parent data.Parent = nil adopt(self, from, nil) if changed then changed(self, 'Parent', data) end end}
  return setmetatable(o, {__metatable = 'locked', __tostring = function() return data.Name end,
    __index = function(_, k)
      if k == 'ClassName' then return class end
      if k == 'Changed' then return changedSignal end
      if data[k] ~= nil then return data[k] end
      if methods[k] then return methods[k] end
      if extra and extra[k] ~= nil then return extra[k] end
      return find(kids, k)
    end,
    __newindex = function(self, k, v)
      if k == 'Parent' then adopt(self, data.Parent, v) end
      data[k] = v
      if changed then changed(self, k, data) end
      if k == 'Value' then fireChanged(v) end
    end})
end
local function statShow(v)
  if playerStats and v.Parent == playerStats and v.Value ~= nil then hset(0, 'Stat', v.Name, tostring(v.Value)) end
end
local function container(class)
  return object(class, {}, nil, function(self, k, data)
    if (k == 'Parent' or k == 'Name') and data.Parent and data.Name == 'leaderstats' and data.Parent ~= workspace and rawget(data.Parent, 'Character') then
      playerStats = self
      data.Parent.leaderstats = self
      for _, v in ipairs(rawget(self, 'kids')) do statShow(v) end
    end
  end)
end
local VALUES = {IntValue = 0, NumberValue = 0, StringValue = '', BoolValue = false, ObjectValue = false, Vector3Value = v3(), Color3Value = Color3.new()}

local function partId(p)
  for id, o in pairs(parts) do if o == p then return id end end
end
local function light(class)
  local lit
  return object(class, {Brightness = 2, Range = 30, Color = Color3.new(1, 1, 1), Enabled = true}, nil, function(_, k, data)
    local id = data.Parent and partId(data.Parent)
    if lit and lit ~= id then hset(lit, 'Light', string.lower(class), false) end
    lit = id
    if id then local c = data.Color hset(id, 'Light', string.lower(class), data.Enabled, data.Brightness, data.Range, c.R, c.G, c.B) end
  end)
end
local function effect(class)
  local on
  return object(class, {Enabled = true}, nil, function(_, k, data)
    local id = data.Parent and data.Enabled and partId(data.Parent) or nil
    if on and on ~= id then hset(on, 'Effect', string.lower(class), false) end
    on = id
    if id then hset(id, 'Effect', string.lower(class), true) end
  end)
end
local function explosion()
  local done = false
  return object('Explosion', {Position = v3(), BlastRadius = 8}, nil, function(_, k, data)
    if k == 'Parent' and data.Parent and not done then
      done = true
      hset(0, 'Explode', data.Position.X, data.Position.Y, data.Position.Z, data.BlastRadius)
    end
  end)
end
local function sound()
  local o
  o = object('Sound', {SoundId = 'checkpoint'}, {Play = function() hset(0, 'Sound', tostring(o.SoundId)) end})
  return o
end
local function event(class)
  local heard, fire = signal()
  local server, fireServer = signal()
  return object(class, {}, {Event = heard, OnClientEvent = heard, OnServerEvent = server,
    Fire = function(_, ...) fire(...) end,
    FireClient = function(_, _, ...) fire(...) end,
    FireAllClients = function(_, ...) fire(...) end,
    FireServer = function(_, ...) fireServer(localPlayerRef, ...) end})
end

local function create(class)
  if class == 'Part' or class == 'WedgePart' or class == 'SpawnLocation' then
    local p = make(class == 'Part' and 'Part' or class) hset(last, 'New')
    if class == 'WedgePart' then hset(last, 'Shape', 'wedge') end
    return p
  end
  if class == 'Frame' or class == 'TextLabel' or class == 'TextButton' then return gui(class) end
  if VALUES[class] ~= nil then
    return object(class, {Value = VALUES[class], Name = 'Value'}, nil, function(self) statShow(self) end)
  end
  if class == 'PointLight' or class == 'SpotLight' then return light(class) end
  if class == 'Fire' or class == 'Smoke' or class == 'Sparkles' then return effect(class) end
  if class == 'Explosion' then return explosion() end
  if class == 'Sound' then return sound() end
  if class == 'BindableEvent' or class == 'RemoteEvent' then return event(class) end
  if class ~= 'Folder' and class ~= 'Model' and class ~= 'Configuration' and class ~= 'ScreenGui' then
    hlog('warn', class .. ' can be made, but it does nothing in CoreX yet')
  end
  return container(class)
end
local Instance = {new = function(class, parent)
  assert(type(class) == 'string' and #class > 0 and #class <= 40, 'Instance.new needs a class name')
  local thing = create(class)
  if parent then thing.Parent = parent end
  return thing
end}

local camera = setmetatable({}, {__metatable = 'locked', __tostring = function() return 'Camera' end,
  __index = function(_, k)
    if k == 'FieldOfView' or k == 'CameraMode' or k == 'MinZoomDistance' or k == 'MaxZoomDistance' then
      return (hget(0, k == 'CameraMode' and k or 'Camera' .. k))
    end
  end,
  __newindex = function(t, k, v)
    if k == 'FieldOfView' or k == 'CameraMode' or k == 'MinZoomDistance' or k == 'MaxZoomDistance' then hset(0, k == 'CameraMode' and k or 'Camera' .. k, v) else rawset(t, k, v) end
  end})
workspace = folder('Workspace', function()
  local all = {table.unpack(order)}
  for _, m in ipairs(loose) do all[#all + 1] = m end
  return all
end, {CurrentCamera = camera}, {Gravity = true})
storage = folder('ReplicatedStorage', function() return loose end)

-- the player
local humanoid = setmetatable({}, {__metatable = 'locked', __index = function(t, k)
  if k == 'Health' or k == 'WalkSpeed' or k == 'JumpPower' then return (hget(0, k)) end
  if k == 'MaxHealth' then return 100 end
  if k == 'Name' then return 'Humanoid' end
  if k == 'TakeDamage' then return function(_, n) hset(0, 'Health', hget(0, 'Health') - n) end end
  if k == 'Died' then return rawget(t, 'died') end
end, __newindex = function(_, k, v)
  if k == 'Health' or k == 'WalkSpeed' or k == 'JumpPower' then hset(0, k, v) end
end})
local diedSignal, fireDied = signal()
rawset(humanoid, 'died', diedSignal)
local root = setmetatable({}, {__metatable = 'locked', __index = function(_, k)
  if k == 'Position' then return v3(hget(0, 'Position')) end
  if k == 'Name' then return 'HumanoidRootPart' end
end, __newindex = function(_, k, v) if k == 'Position' then hset(0, 'Position', v.X, v.Y, v.Z) end end})
local character = folder('Character', function() return {humanoid, root} end)
rawset(root, 'Parent', character)
local localPlayer = {PlayerGui = nil, Name = (hget(0, 'Name')), Character = character}
localPlayerRef = localPlayer
local added, fireAdded = signal()
local players = folder('Players', function() return {localPlayer} end, {PlayerAdded = added,
  GetPlayerFromCharacter = function(_, c) if c == character then return localPlayer end end,
  GetPlayers = function() return {localPlayer} end})

local heartbeat, beat = signal()
local run = {Heartbeat = heartbeat, RenderStepped = heartbeat}
local began, fireBegan = signal()
local ended, fireEnded = signal()
local input = {InputBegan = began, InputEnded = ended}
function __key(code, down) (down and fireBegan or fireEnded)({KeyCode = code, UserInputType = code == 'MouseButton1' and code or 'Keyboard'}, false) end

local TweenInfo = {new = function(t) return {Time = t or 1} end}
local tweens = {Create = function(_, object, info, goals)
  local done, finish = signal()
  local link
  local tween = {Completed = done}
  function tween:Cancel() if link then link:Disconnect() link = nil end end
  function tween:Play()
    self:Cancel()
    local from, t = {}, 0
    for k in pairs(goals) do from[k] = object[k] end
    link = heartbeat:Connect(function(dt)
      t = math.min(1, t + dt / math.max(info.Time, 0.01))
      for k, to in pairs(goals) do
        local a = from[k]
        if type(to) == 'number' then object[k] = a + (to - a) * t
        elseif to.Position then object[k] = CFrame.new(a.Position:Lerp(to.Position, t))
        else object[k] = a:Lerp(to, t) end
      end
      if t >= 1 then self:Cancel() finish() end
    end)
  end
  return tween
end}
local debris = {AddItem = function(_, thing, life) task.delay(life or 10, function() thing:Destroy() end) end}

local tools = {}
function __tool(i, name)
  local equipped, equip = signal()
  local unequipped, unequip = signal()
  local activated, activate = signal()
  local attributes = {}
  local t = {Name = name, ClassName = 'Tool', Equipped = equipped, Unequipped = unequipped, Activated = activated, Enabled = true,
    IsA = function(_, c) return c == 'Tool' end,
    SetAttribute = function(_, n, v) attributes[n] = v end, GetAttribute = function(_, n) return attributes[n] end}
  tools[i] = {Equipped = equip, Unequipped = unequip, Activated = activate, object = t}
  __holder(-100 - i, t)
end
function __toolEvent(i, event) local t = tools[i] if t and (event ~= 'Activated' or t.object.Enabled) then t[event]() end end

local services = {TweenService = tweens, UserInputService = input, Debris = debris, Workspace = workspace, Players = players, ReplicatedStorage = storage, ServerScriptService = storage, RunService = run}
local game = {GetService = function(_, n) return services[n] or error(tostring(n) .. ' is not a service CoreX has yet', 2) end}
for k, v in pairs(services) do game[k] = v end

math.clamp = function(n, a, b) return math.max(a, math.min(b, n)) end
math.round = function(n) return math.floor(n + 0.5) end
math.sign = function(n) return n > 0 and 1 or n < 0 and -1 or 0 end
table.find = function(t, v) for i, x in ipairs(t) do if x == v then return i end end end
string.split = function(s, sep) local out = {} sep = sep or ',' local from = 1 while true do local a, b = string.find(s, sep, from, true) if not a or #sep == 0 then break end out[#out + 1] = string.sub(s, from, a - 1) from = b + 1 end out[#out + 1] = string.sub(s, from) return out end
local shared, loaded = {}, {}
local safe = {assert = assert, error = error, ipairs = ipairs, next = next, pairs = pairs, pcall = pcall, select = select,
  tonumber = tonumber, tostring = tostring, type = type, unpack = table.unpack, rawget = rawget, rawset = rawset, rawequal = rawequal,
  setmetatable = setmetatable, getmetatable = getmetatable, math = math, string = string, table = table, coroutine = coroutine,
  Instance = Instance, UDim2 = UDim2, Vector3 = Vector3, CFrame = CFrame, BrickColor = BrickColor, Enum = Enum, Random = Random, TweenInfo = TweenInfo, tick = function() return clock end, os = {clock = function() return clock end, time = function() return math.floor(clock) end}, Color3 = Color3, workspace = workspace, game = game, task = task, wait = task.wait,
  spawn = task.spawn, delay = task.delay, time = function() return clock end, typeof = type, _G = shared}
local function say(kind)
  return function(...)
    local out = {}
    for i = 1, select('#', ...) do out[#out + 1] = tostring((select(i, ...))) end
    hlog(kind, table.concat(out, ' '))
  end
end
safe.print, safe.warn = say('print'), say('warn')

local function compile(name, source, self, own)
  local env = setmetatable({script = self, game = own}, {__index = safe})
  local f, why = load(source, '=' .. name, 't', env)
  if not f then error(why, 0) end
  return f
end
safe.require = function(m)
  assert(type(m) == 'table' and m.ClassName == 'ModuleScript', 'require needs a ModuleScript')
  if loaded[m] == nil then
    local value = compile(m.Name, m.source, m)()
    assert(value ~= nil, m.Name .. ' must return something')
    loaded[m] = value
  end
  return loaded[m]
end

local guiList = {}
__guiClick = function(i) if guiList[i] then rawget(guiList[i], 'fire')() end end
local playerGui = folder('PlayerGui', function() return guiList end)
local scripts = {}
function __holder(id, object) holders[id] = {object, {}} end
function __part(id, name) local p, children = part(id, name) holders[id] = {p, children} end
function __script(kind, name, source, id)
  local holder = holders[id]
  local parent = holder and holder[1] or (id == -2 and playerGui) or workspace
  if kind == 'modulescript' then
    local m = module(name, source, parent)
    if holder then table.insert(holder[2], m) else loose[#loose + 1] = m end
  else
    scripts[#scripts + 1] = {kind = kind, name = name, source = source, parent = parent}
  end
end
function __boot()
  localPlayer.PlayerGui = playerGui
  for _, s in ipairs(scripts) do
    local isLocal = s.kind == 'localscript'
    players.LocalPlayer = nil
    local self = {Name = s.name, ClassName = isLocal and 'LocalScript' or 'Script', Parent = s.parent}
    -- like Roblox, only LocalScripts know who the local player is
    local view = isLocal and folder('Players', function() return {localPlayer} end, {LocalPlayer = localPlayer,
      GetPlayerFromCharacter = players.GetPlayerFromCharacter, GetPlayers = players.GetPlayers}) or players
    local mine = {Players = view, GetService = function(_, n) if n == 'Players' then return view end return game:GetService(n) end}
    setmetatable(mine, {__index = game})
    local ok, f = pcall(compile, s.name, s.source, self, mine)
    if ok then task.spawn(f) else hlog('error', tostring(f)) end
  end
end
function __joined() fireAdded(localPlayer) end
function __frame(dt)
  clock = clock + dt
  local due = sleeping
  sleeping = {}
  for _, s in ipairs(due) do
    if s.at <= clock and s.from < clock then step(s.co) else sleeping[#sleeping + 1] = s end
  end
  beat(dt)
end
function __gui(i, name, class)
  local clicked, fire = signal()
  local o = {}
  local keys = {Text = true, Visible = true, BackgroundColor3 = true}
  setmetatable(o, {__metatable = 'locked', __index = function(_, k)
      if k == 'Name' then return name end
      if k == 'ClassName' then return class end
      if k == 'MouseButton1Click' or k == 'Activated' then return clicked end
      if k == 'BackgroundColor3' then return Color3.new(hget(-i, k)) end
      if keys[k] then return (hget(-i, k)) end
      error(tostring(k) .. ' is not a valid member of ' .. name, 2)
    end, __newindex = function(_, k, v)
      assert(keys[k], tostring(k) .. ' cannot be set on ' .. name)
      if k == 'BackgroundColor3' then hset(-i, k, v.R, v.G, v.B) else hset(-i, k, v) end
    end})
  guiList[#guiList + 1] = o
  rawset(o, 'fire', fire)
end

function __touch(id) if fireTouched[id] and parts[id].Parent then fireTouched[id](root) end end
function __died() fireDied() end
`;
  // host: { get(id, key) -> [values], set(id, key, values), log(kind, text) }
  // parts: [{ id, name, scripts }], loose: scripts that aren't inside a part
  // Lua has no +=, so turn "a.b += c" into "a.b = a.b + (c)" before running
  const TERM = String.raw`(?:-|#|not )?(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\((?:[^()\n]|\((?:[^()\n]|\([^()\n]*\))*\))*\)|[\w.]+(?:[ \t]*(?:\((?:[^()\n]|\((?:[^()\n]|\([^()\n]*\))*\))*\)|\[[^\]\n]*\]|[.:]\w+))*)`;
  const COMPOUND = new RegExp(String.raw`^([^\n"'-]*?)\b([A-Za-z_]\w*(?:\.\w+|\[\w+\])*)[ \t]*(\.\.|[-+*\/%^])=[ \t]*(${TERM}(?:[ \t]*(?:\.\.|==|~=|<=|>=|[-+*\/%^<>]|\band\b|\bor\b)[ \t]*${TERM})*)`, 'gm');
  const expand = source => source.replace(COMPOUND, '$1$2 = $2 $3 ($4)');
  // Luau's `hi {name}` strings
  const interpolate = source => source.replace(/`((?:\\.|[^`\\\n])*)`/g, (all, body) =>
    '(' + body.split(/\{([^{}]*)\}/).map((bit, i) => i % 2 ? `tostring(${bit})` : '"' + bit.replace(/(?<!\\)"/g, '\\"') + '"').join(' .. ') + ')');
  function start(host, parts, loose, ui = [], tools = []) {
    const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;
    const L = lauxlib.luaL_newstate();
    for (const [name, open] of [['_G', lualib.luaopen_base], ['table', lualib.luaopen_table], ['string', lualib.luaopen_string],
      ['math', lualib.luaopen_math], ['coroutine', lualib.luaopen_coroutine]]) {
      lauxlib.luaL_requiref(L, to_luastring(name), open, 1); lua.lua_pop(L, 1);
    }
    for (const gone of ['dofile', 'loadfile', 'collectgarbage']) { lua.lua_pushnil(L); lua.lua_setglobal(L, to_luastring(gone)); }

    const text = (S, i) => to_jsstring(lauxlib.luaL_tolstring(S, i));
    const value = (S, i) => {
      const t = lua.lua_type(S, i);
      if (t === lua.LUA_TNUMBER) return lua.lua_tonumber(S, i);
      if (t === lua.LUA_TBOOLEAN) return !!lua.lua_toboolean(S, i);
      return t === lua.LUA_TSTRING ? to_jsstring(lua.lua_tostring(S, i)) : null;
    };
    const push = (S, v) => {
      if (typeof v === 'number') lua.lua_pushnumber(S, v);
      else if (typeof v === 'boolean') lua.lua_pushboolean(S, v);
      else if (typeof v === 'string') lua.lua_pushstring(S, to_luastring(v));
      else lua.lua_pushnil(S);
    };
    const give = (name, f) => { lua.lua_pushcfunction(L, f); lua.lua_setglobal(L, to_luastring(name)); };
    give('__get', S => { const out = host.get(value(S, 1), value(S, 2)); out.forEach(v => push(S, v)); return out.length; });
    give('__set', S => {
      const rest = [];
      for (let i = 3; i <= lua.lua_gettop(S); i++) rest.push(value(S, i));
      host.set(value(S, 1), value(S, 2), rest); return 0;
    });
    give('__log', S => { host.log(value(S, 1), String(value(S, 2)).slice(0, 300)); return 0; });

    // Each frame gets a budget. A script that loops forever without wait() gets all scripts stopped.
    let spent = 0, dead = false;
    const hook = S => {
      if (++spent < 3000 && !dead) return;
      if (!dead) { dead = true; host.log('error', 'Scripts stopped: one ran too long. Add task.wait() inside loops.'); }
      lua.lua_sethook(L, hook, lua.LUA_MASKCOUNT, 1); lua.lua_sethook(S, hook, lua.LUA_MASKCOUNT, 1);
      lauxlib.luaL_error(S, to_luastring('script ran too long'));
    };
    lua.lua_sethook(L, hook, lua.LUA_MASKCOUNT, 1000);

    function call(name, ...args) {
      if (dead) return;
      spent = 0;
      try {
        lua.lua_getglobal(L, to_luastring(name));
        args.forEach(a => push(L, a));
        if (lua.lua_pcall(L, args.length, 0, 0) !== lua.LUA_OK) { if (!dead) host.log('error', text(L, -1)); lua.lua_settop(L, 0); }
      } catch (e) { dead = true; host.log('error', 'Scripts stopped.'); }
    }

    if (lauxlib.luaL_loadstring(L, to_luastring(PRELUDE)) !== lua.LUA_OK || lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) {
      throw new Error(text(L, -1));
    }
    const add = (s, id) => call('__script', s.type, s.name, expand(interpolate(s.source)), id);
    for (const p of parts) { call('__part', p.id, p.name); p.scripts.forEach(s => add(s, p.id)); }
    ui.forEach((g, i) => call('__gui', i + 1, g.name, g.shape));
    tools.forEach((tool, i) => call('__tool', i + 1, tool.name));
    loose.forEach(s => { const i = tools.findIndex(tool => tool.id === s.in); add(s, i >= 0 ? -101 - i : s.in === 'startergui' ? -2 : -1); });
    call('__boot');
    call('__joined');
    return {
      frame: dt => call('__frame', dt),
      touch: id => call('__touch', id),
      died: () => call('__died'),
      key: (code, down) => call('__key', code, down),
      tool: (i, event) => call('__toolEvent', i, event),
      click: id => call('__click', id),
      stop() { dead = true; }
    };
  }
  return { start, prepare: source => expand(interpolate(source)) };
})();
