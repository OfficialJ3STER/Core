// In-game text chat, proximity voice chat, and the bubbles and mic icons over players' heads.
const Social = (() => {
  const $ = id => document.getElementById(id);
  const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/></svg>';
  const COLORS = ['#ff6b6b', '#4fd1c5', '#63b3ed', '#68d391', '#f6ad55', '#d6a0ff', '#fbd38d', '#ff8ac4'];
  const RTC = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

  let send = () => false, myId = 0, unread = false, open = true;
  let mic = null, muted = false, talking = false, meter = null, heardAt = 0;
  const peers = new Map(); // id -> { pc, audio, waiting }
  const people = new Map(); // id -> { name, voice, talking }
  const overhead = new Map(); // id -> { box, bubble, mic, until }
  const blocked = new Set(); // ids you muted

  const colorFor = name => COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  function line(name, text, system) {
    const row = el('div', system ? 'system' : '');
    if (name) { const who = el('b', '', name + ': '); who.style.color = colorFor(name); row.append(who); }
    row.append(text);
    const log = $('chatLines'); log.append(row);
    while (log.children.length > 60) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
  }
  function head(id) {
    let o = overhead.get(id);
    if (!o) {
      o = { box: el('div', 'overhead'), bubble: el('div', 'bubble'), mic: el('div', 'talk'), until: 0 };
      o.mic.innerHTML = MIC; o.bubble.hidden = o.mic.hidden = true;
      o.box.append(o.bubble, o.mic); $('overheads').append(o.box); overhead.set(id, o);
    }
    return o;
  }
  function panel(on) {
    open = on; $('chat').hidden = !on;
    if (on) unread = false;
    buttons();
  }
  function buttons() {
    $('chatToggle').setAttribute('aria-pressed', open);
    $('chatToggle').classList.toggle('unread', unread);
    const live = mic && !muted;
    $('micToggle').classList.toggle('off', !live);
    $('micToggle').classList.toggle('talking', talking);
    $('micToggle').title = !mic ? 'Turn on voice chat' : muted ? 'Unmute your mic' : 'Mute your mic';
    $('micToggle').setAttribute('aria-label', $('micToggle').title);
    $('voiceLeave').hidden = !mic;
  }

  // ---- voice: each pair of players in voice chat connects directly (WebRTC) ----
  const tellPeer = (id, data) => send({ t: 'rtc', to: id, data });
  function hangUp(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id); peer.pc.close(); peer.audio.srcObject = null;
  }
  function dial(id) {
    hangUp(id);
    const pc = new RTCPeerConnection(RTC), audio = new Audio();
    const peer = { pc, audio, waiting: [] };
    audio.autoplay = true; audio.volume = 0;
    mic.getTracks().forEach(t => pc.addTrack(t, mic));
    pc.onicecandidate = e => { if (e.candidate) tellPeer(id, { candidate: e.candidate }); };
    pc.ontrack = e => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); };
    peers.set(id, peer);
    return peer;
  }
  async function call(id) {
    const { pc } = dial(id);
    await pc.setLocalDescription(await pc.createOffer());
    tellPeer(id, { description: pc.localDescription });
  }
  async function signal(from, data) {
    if (!mic || !data) return;
    let peer = peers.get(from);
    if (data.description) {
      if (data.description.type === 'offer') peer = dial(from);
      if (!peer) return;
      await peer.pc.setRemoteDescription(data.description);
      for (const c of peer.waiting.splice(0)) await peer.pc.addIceCandidate(c);
      if (data.description.type === 'offer') {
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        tellPeer(from, { description: peer.pc.localDescription });
      }
    } else if (data.candidate && peer) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate); else peer.waiting.push(data.candidate);
    }
  }
  function setTalking(on) {
    if (on === talking) return;
    talking = on; send({ t: 'talk', on }); buttons();
  }
  function listen(stream) {
    const ctx = new AudioContext(), analyser = ctx.createAnalyser(), samples = new Float32Array(512);
    analyser.fftSize = 512; ctx.createMediaStreamSource(stream).connect(analyser);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const loud = Math.sqrt(samples.reduce((n, x) => n + x * x, 0) / samples.length);
      if (loud > .02 && !muted) heardAt = performance.now();
      setTalking(!muted && performance.now() - heardAt < 350);
    }, 80);
    meter = { stop() { clearInterval(timer); ctx.close(); } };
  }
  async function startVoice() {
    $('voiceAsk').hidden = true;
    if (!navigator.mediaDevices || !window.RTCPeerConnection) return line('', "Voice chat doesn't work on this device.", true);
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { return line('', 'Core could not use your microphone. Check that it is plugged in and allowed.', true); }
    if ($('obby').hidden) return stopVoice(); // left the game while being asked
    muted = false; listen(mic); send({ t: 'voice', on: true }); buttons();
    line('', 'Voice chat is on. Players close to you can hear you.', true);
  }
  function stopVoice() {
    if (meter) meter.stop();
    if (mic) mic.getTracks().forEach(t => t.stop());
    [...peers.keys()].forEach(hangUp);
    if (mic) send({ t: 'voice', on: false });
    meter = mic = null; muted = talking = false; buttons();
  }
  function micButton() {
    if (!mic) { $('voiceAsk').hidden = !$('voiceAsk').hidden; return; }
    muted = !muted; mic.getAudioTracks().forEach(t => { t.enabled = !muted; });
    if (muted) setTalking(false);
    buttons();
  }

  // ---- what the game tells us ----
  function add(p) { people.set(p.id, { name: p.name, voice: !!p.voice, talking: false }); }
  function remove(id) {
    hangUp(id); people.delete(id);
    const o = overhead.get(id);
    if (o) { o.box.remove(); overhead.delete(id); }
  }
  function message(d) {
    if (d.t === 'welcome') {
      myId = d.you; d.players.forEach(add);
      if (mic) send({ t: 'voice', on: true }); // reconnected
    } else if (d.t === 'join') add(d.player);
    else if (d.t === 'leave') remove(d.id);
    else if (d.t === 'chat') {
      if (blocked.has(d.id)) return;
      line(d.name, d.text);
      const o = head(d.id); o.bubble.textContent = d.text; o.bubble.hidden = false; o.until = performance.now() + 4000 + d.text.length * 50;
      if (!open && d.id !== myId) { unread = true; buttons(); }
    } else if (d.t === 'slow') line('', 'You are sending messages too fast. Wait a moment.', true);
    else if (d.t === 'voice') {
      const who = people.get(d.id);
      if (who) { who.voice = d.on; who.talking = false; }
      if (!d.on) hangUp(d.id);
    } else if (d.t === 'peers') d.ids.forEach(id => call(id).catch(() => hangUp(id)));
    else if (d.t === 'rtc') signal(d.from, d.data).catch(() => hangUp(d.from));
    else if (d.t === 'talk') { const who = people.get(d.id); if (who) who.talking = d.on; }
  }

  // Move bubbles and mic icons with their players, and set how loud each voice is.
  // self and others are avatar models; near and far are distances in world units.
  const spot = new THREE.Vector3();
  function frame(cam, self, others, near, far) {
    const now = performance.now(), w = innerWidth, h = innerHeight;
    for (const [id, peer] of peers) {
      const o = others.get(id);
      const d = o ? o.m.position.distanceTo(self.position) : far;
      peer.audio.volume = !o || blocked.has(id) ? 0 : Math.max(0, Math.min(1, (far - d) / (far - near))) ** 2 * Sound.voiceVolume();
    }
    for (const id of [myId, ...others.keys()]) {
      const mine = id === myId, m = mine ? self : others.get(id).m;
      const speaking = mine ? talking : !!(people.get(id) || {}).talking && !blocked.has(id);
      if (!speaking && !overhead.has(id)) continue;
      const o = head(id);
      o.mic.hidden = !speaking;
      if (now > o.until) o.bubble.hidden = true;
      // you have no name tag, so yours sits lower
      spot.copy(m.position); spot.y += (mine ? 5.6 : 6.7) * m.scale.y; spot.project(cam);
      const seen = (mine || m.visible) && spot.z < 1 && (!mine || m.visible);
      o.box.hidden = !seen || (o.mic.hidden && o.bubble.hidden);
      if (seen) o.box.style.transform = `translate(${(spot.x + 1) / 2 * w}px,${(1 - spot.y) / 2 * h}px) translate(-50%,-100%)`;
    }
  }

  function start(sender) {
    send = sender;
    $('chatLines').replaceChildren(); $('overheads').replaceChildren(); overhead.clear(); people.clear(); blocked.clear(); unread = false;
    line('', 'Be kind. Never share your real name, address or password.', true);
    panel(innerWidth > 700 && innerHeight > 500);
  }
  // the connection dropped: forget everyone until we are welcomed back
  function lost() { [...people.keys()].forEach(remove); }
  function stop() {
    stopVoice(); lost(); send = () => false; $('voiceAsk').hidden = true; $('chatText').value = ''; $('chatText').blur();
    $('overheads').replaceChildren(); overhead.clear();
  }

  $('chatToggle').onclick = () => { $('chatToggle').blur(); panel(!open); };
  $('micToggle').onclick = () => { $('micToggle').blur(); micButton(); };
  $('voiceYes').onclick = startVoice;
  $('voiceNo').onclick = () => { $('voiceAsk').hidden = true; };
  $('voiceLeave').onclick = () => { stopVoice(); line('', 'You left voice chat.', true); };

  return {
    start, stop, lost, message, frame,
    open() { panel(true); $('chatText').focus(); },
    submit() {
      const text = $('chatText').value.trim();
      if (text && !send({ t: 'chat', text })) line('', "You're not connected, so chat is off right now.", true);
      $('chatText').value = '';
    },
    isMuted: id => blocked.has(id),
    toggleMute(id) { blocked.has(id) ? blocked.delete(id) : blocked.add(id); const o = overhead.get(id); if (o) o.bubble.hidden = true; }
  };
})();
