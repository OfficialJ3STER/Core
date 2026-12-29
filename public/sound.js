// Game sounds, made in the browser so there is nothing to download, and the volume settings.
const Sound = (() => {
  const KEY = 'core-volume';
  let volume = { game: 70, voice: 100 }, ctx = null;
  try { Object.assign(volume, JSON.parse(localStorage.getItem(KEY))); } catch (e) {}
  // [start pitch, end pitch, seconds, wave]
  const SOUNDS = { jump: [260, 520, .14, 'square'], die: [300, 60, .45, 'sawtooth'], swing: [700, 180, .12, 'triangle'], checkpoint: [520, 1040, .25, 'sine'], win: [440, 1320, .7, 'triangle'] };
  function play(name) {
    const s = SOUNDS[name], loud = volume.game / 100;
    if (!s || !loud) return;
    try {
      ctx = ctx || new AudioContext(); ctx.resume();
      const osc = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime;
      osc.type = s[3]; osc.frequency.setValueAtTime(s[0], at); osc.frequency.exponentialRampToValueAtTime(s[1], at + s[2]);
      gain.gain.setValueAtTime(.12 * loud, at); gain.gain.exponentialRampToValueAtTime(.001, at + s[2]);
      osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(at + s[2]);
    } catch (e) {}
  }
  for (const [id, key] of [['volGame', 'game'], ['volVoice', 'voice']]) {
    const slider = document.getElementById(id);
    slider.value = volume[key];
    slider.oninput = () => { volume[key] = Number(slider.value); try { localStorage.setItem(KEY, JSON.stringify(volume)); } catch (e) {} };
    slider.onchange = () => { if (key === 'game') play('checkpoint'); };
  }
  return { play, voiceVolume: () => Math.max(0, Math.min(1, volume.voice / 100)) };
})();
