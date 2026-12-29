// What players type in game is cleaned up here, on the server, before anyone sees it.
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'asshole', 'bastard', 'slut', 'whore', 'nigger', 'nigga', 'faggot', 'fag', 'retard', 'porn', 'sex', 'kys'];
const LOOKS_LIKE = { a: '[a@4]', e: '[e3]', i: '[i1!]', o: '[o0]', s: '[s$5]' };
const ENDINGS = '(?:s|es|ed|er|ers|ing|y)?';
const words = new RegExp(`(?<![a-z])(?:${BAD.map(w => [...w].map(c => (LOOKS_LIKE[c] || c) + '+').join('')).join('|')})${ENDINGS}(?![a-z])`, 'gi');
const private_ = [
  /\b(?:https?:\/\/|www\.)\S+/gi, // links
  /\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|gg|io|me|co|tv|xyz)\b\S*/gi,
  /\S+@\S+\.\S+/g, // email addresses
  /\+?\d(?:[\s().-]*\d){6,}/g // phone numbers
];

module.exports = text => {
  if (typeof text !== 'string') return '';
  let out = text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  for (const what of [...private_, words]) out = out.replace(what, m => '#'.repeat(Math.min(m.length, 8)));
  return out;
};
