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
vm.__add = function(a, b) return v3(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
vm.__sub = function(a, b) return v3(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
vm.__unm = function(a) return v3(-a.X, -a.Y, -a.Z) end
vm.__mul = function(a, b) if type(a) == 'number' then a, b = b, a end if type(b) == 'number' then return v3(a.X * b, a.Y * b, a.Z * b) end return v3(a.X * b.X, a.Y * b.Y, a.Z * b.Z) end
vm.__div = function(a, b) if type(b) == 'number' then return v3(a.X / b, a.Y / b, a.Z / b) end return v3(a.X / b.X, a.Y / b.Y, a.Z / b.Z) end
vm.__eq = function(a, b) return a.X == b.X and a.Y == b.Y and a.Z == b.Z end
vm.__tostring = function(a) return fmt('%g, %g, %g', a.X, a.Y, a.Z) end
vm.__index = function(a, k)
  if k == 'Magnitude' then return math.sqrt(a.X * a.X + a.Y * a.Y + a.Z * a.Z) end
  if k == 'Unit' then local m = math.sqrt(a.X * a.X + a.Y * a.Y + a.Z * a.Z) if m == 0 then return v3() end return a / m end
end

local Color3 = {}
local cm = {__metatable = 'locked'}
function Color3.new(r, g, b) return setmetatable({R = r or 0, G = g or 0, B = b or 0}, cm) end
function Color3.fromRGB(r, g, b) return Color3.new((r or 0) / 255, (g or 0) / 255, (b or 0) / 255) end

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
local workspace, storage

local function find(list, name) for _, o in ipairs(list) do if o.Name == name then return o end end end

local function folder(name, list, extra)
  local f = {}
  return setmetatable(f, {__metatable = 'locked', __tostring = function() return name end,
    __index = function(_, k)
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

local function part(id, name)
  local touched, fire = signal()
  local p, children = {}, {}
  local gone = false
  local methods = {
    Destroy = function() gone = true hset(id, 'Destroy') for i, o in ipairs(order) do if o == p then table.remove(order, i) break end end byName[name] = nil end,
    FindFirstChild = function(_, n) return find(children, n) end,
    WaitForChild = function(_, n) return find(children, n) end,
    GetChildren = function() return {table.unpack(children)} end,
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
      if k == 'Transparency' or k == 'CanCollide' or k == 'Material' or k == 'Brightness' or k == 'Range' or k == 'Enabled' then return (hget(id, k)) end
      if k == 'Anchored' then return true end
      local child = find(children, k)
      if child then return child end
      error(tostring(k) .. ' is not a valid member of ' .. name, 2)
    end,
    __newindex = function(_, k, v)
      if k == 'Position' or k == 'Size' or k == 'Rotation' then hset(id, k, v.X, v.Y, v.Z)
      elseif k == 'Color' then hset(id, k, v.R, v.G, v.B)
      elseif k == 'Transparency' or k == 'CanCollide' or k == 'Material' or k == 'Brightness' or k == 'Range' or k == 'Enabled' then hset(id, k, v)
      elseif k == 'Name' then byName[name] = nil name = tostring(v) byName[name] = p
      elseif k ~= 'Anchored' then error(tostring(k) .. ' cannot be set on ' .. name, 2) end
    end})
  parts[id], fireTouched[id] = p, fire
  order[#order + 1] = p
  byName[name] = byName[name] or p
  return p, children
end

workspace = folder('Workspace', function()
  local all = {table.unpack(order)}
  for _, m in ipairs(loose) do all[#all + 1] = m end
  return all
end)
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
local localPlayer = {Name = (hget(0, 'Name')), Character = character}
local players = folder('Players', function() return {localPlayer} end, {
  GetPlayerFromCharacter = function(_, c) if c == character then return localPlayer end end,
  GetPlayers = function() return {localPlayer} end})

local heartbeat, beat = signal()
local run = {Heartbeat = heartbeat, RenderStepped = heartbeat}
local services = {Workspace = workspace, Players = players, ReplicatedStorage = storage, ServerScriptService = storage, RunService = run}
local game = {GetService = function(_, n) return services[n] or error(tostring(n) .. ' is not a service CoreX has yet', 2) end}
for k, v in pairs(services) do game[k] = v end

local shared, loaded = {}, {}
local safe = {assert = assert, error = error, ipairs = ipairs, next = next, pairs = pairs, pcall = pcall, select = select,
  tonumber = tonumber, tostring = tostring, type = type, unpack = table.unpack, rawget = rawget, rawset = rawset, rawequal = rawequal,
  setmetatable = setmetatable, getmetatable = getmetatable, math = math, string = string, table = table, coroutine = coroutine,
  Vector3 = Vector3, Color3 = Color3, workspace = workspace, game = game, task = task, wait = task.wait,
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

local scripts, holders = {}, {}
function __part(id, name) local p, children = part(id, name) holders[id] = {p, children} end
function __script(kind, name, source, id)
  local holder = holders[id]
  local parent = holder and holder[1] or workspace
  if kind == 'modulescript' then
    local m = module(name, source, parent)
    if holder then table.insert(holder[2], m) else loose[#loose + 1] = m end
  else
    scripts[#scripts + 1] = {kind = kind, name = name, source = source, parent = parent}
  end
end
function __boot()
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
function __frame(dt)
  clock = clock + dt
  local due = sleeping
  sleeping = {}
  for _, s in ipairs(due) do
    if s.at <= clock and s.from < clock then step(s.co) else sleeping[#sleeping + 1] = s end
  end
  beat(dt)
end
function __touch(id) if fireTouched[id] and parts[id].Parent then fireTouched[id](root) end end
function __died() fireDied() end
`;
  // host: { get(id, key) -> [values], set(id, key, values), log(kind, text) }
  // parts: [{ id, name, scripts }], loose: scripts that aren't inside a part
  function start(host, parts, loose) {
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
    const add = (s, id) => call('__script', s.type, s.name, s.source, id);
    for (const p of parts) { call('__part', p.id, p.name); p.scripts.forEach(s => add(s, p.id)); }
    loose.forEach(s => add(s, -1));
    call('__boot');
    return {
      frame: dt => call('__frame', dt),
      touch: id => call('__touch', id),
      died: () => call('__died'),
      stop() { dead = true; }
    };
  }
  return { start };
})();
