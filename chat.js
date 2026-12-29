// What players type in game is cleaned up here, on the server, before anyone sees it.
// Swear words are blocked with their endings, slurs too. "ANYWHERE" words are blocked inside longer words.
const ANYWHERE = ['motherfucker', 'fuck', 'nigger', 'nigga', 'faggot', 'cunt', 'bullshit', 'dickhead', 'dumbass', 'jackass', 'asshole'];
const SWEARS = ['shit', 'bitch', 'dick', 'pussy', 'cock', 'ass', 'bastard', 'slut', 'whore', 'porn', 'sex', 'sexy', 'penis', 'vagina', 'boob', 'nude', 'rape', 'piss', 'wank', 'prick', 'twat', 'hoe', 'cum', 'kys', 'stfu', 'wtf', 'milf', 'dildo', 'horny', 'nazi', 'hitler', 'kill yourself', 'kill urself'];
const SLURS = ['fag', 'retard', 'tranny', 'trannie', 'kike', 'spic', 'chink', 'gook', 'wetback', 'coon', 'dyke', 'paki', 'beaner', 'raghead', 'nig', 'negro'];
const LOOKS_LIKE = { a: '[a@4]', e: '[e3]', i: '[i1!|]', o: '[o0]', s: '[s$5]', t: '[t7]', u: '[uv]', g: '[g9]', ' ': '[\\s_.-]*' };
const spell = w => [...w].map(c => (LOOKS_LIKE[c] || c) + (c === ' ' ? '' : '+')).join('');
const some = list => list.map(spell).join('|');
const RULES = [
  new RegExp(`(?:${some(ANYWHERE)})`, 'gi'),
  new RegExp(`(?<![a-z])(?:${some(SWEARS)})(?:s|es|ed|er|ers|ing|in|y)?(?![a-z])`, 'gi'),
  new RegExp(`(?<![a-z])(?:${some(SLURS)})(?:s|es|ed)?(?![a-z])`, 'gi')
];
const private_ = [
  /\b(?:https?:\/\/|www\.)\S+/gi, // links
  /\S+@\S+\.\S+/g, // email addresses
  /\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|gg|io|me|co|tv|xyz)\b\S*/gi,
  /\+?\d(?:[\s().-]*\d){6,}/g // phone numbers
];
const hashes = m => '#'.repeat(Math.min(m.length, 8));
const censor = text => RULES.reduce((out, rule) => out.replace(rule, hashes), text);
// "f u c k" and "s.h.i.t": single characters with gaps between them
const SPACED = /(?<![a-z0-9])(?:[a-z0-9@$!|][\s._*+-]+){2,}[a-z0-9@$!|](?![a-z0-9])/gi;

module.exports = text => {
  if (typeof text !== 'string') return '';
  // full-width and accented letters count as the plain letter
  let out = text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  for (const what of private_) out = out.replace(what, hashes);
  out = out.replace(SPACED, m => { const joined = m.replace(/[\s._*+-]+/g, ''); return censor(joined) !== joined ? hashes(joined) : m; });
  return censor(out);
};
