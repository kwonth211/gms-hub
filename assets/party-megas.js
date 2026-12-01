// Party recruiting lines among in-game megaphones, for the party finder (owner 2026-12-01: show megaphone party
// recruiting on /party/ so the board is never empty). Shared by the worker (/megaphones?party=1) and the tests.
// Built from two days of real megaphones: true recruiting looks like "R> Ice/Lightning Mage for Grinding Party",
// "LF Haste or IL/FP Mage to duo at Skeledogs", "J dtomb party", "LF Spot in BL3". The traps it must skip are trades
// ("B> Mushmom Spore"), defame campaigns at a boss map, social "party @ Kerning pharmacy" calls and OCR reading "if" as
// "lf" ("lf you hate scammers").
const MARK = /^(?:r>|r\s|j>|j\s|lfm\b|lfg\b|lfp\b|lf\d?\b|looking for\b)|\b(?:lfm|lfg|lfp|lf|looking for|recruiting)\b|구함|구해요|구합니다|모집|구인/;
const TOPIC = /\b(?:party|pt|duo|trio|members?|mems?|spots?|grind(?:ing)?|leech(?:ing)?|exp|farm(?:ing)?|kpq|lpq|opq|ppq|zpq|ellin|pq|mage|il|i\/l|fp|f\/p|ice|lightning|cleric|priest|bishop|haste|sin|assassin|hermit|bandit|chief|dit|archer|bowman|hunter|xbow|crossbow(?:man)?|ranger|warrior|fighter|page|spear(?:man)?|dk|melee|nl|thief|healer|heals?|sair|buccaneer|pirate)\b|파티|파퀘|자리|사냥|버프|힐러/;
const NOT = /(?:^|[\s\]])[bs]>|\b(?:ign|names?|wts|wtb|buy(?:ing)?|sell(?:ing)?|scam(?:mer)?s?|defame|report|offer|pm(?:\s?me)?|pmo|gf|bf|simps?|girls?|guys?|watch party|mesos?)\b|^lf (?:you|u|we|your|ur|ya)\b|\blf (?:you|u|we|your|ur)\b|삽니다|팝니다|구매|판매|사기/;
const PQ = /\b(?:kpq|lpq|opq|ppq|zpq|ellin|pq)\b|파퀘|파티\s?퀘스트/;
const BOSS = /\b(?:mushmom|balrog|zakum|crimson|boss|jr\.?\s?balrog)\b|머쉬맘|보스|발록|자쿰/;
const QUEST = /\bquests?\b|퀘스트|퀘/;

// Category of a recruiting megaphone, as PARTY_TYPES ids ('kpq' | 'boss' | 'quest' | 'hunt'), or '' when the line is not party recruiting.
export function partyMegaCategory(text) {
  const t = String(text || '').replace(/^\[[^\]]*\]\s*/, '').toLowerCase().trim();
  if (!t || !MARK.test(t) || !TOPIC.test(t) || NOT.test(t)) return '';
  if (PQ.test(t)) return 'kpq';
  if (BOSS.test(t)) return 'boss';
  if (QUEST.test(t)) return 'quest';
  return 'hunt';
}

// A cheap SQL prefilter for the same lines (the classifier above makes the decision).
export const PARTY_MEGA_SQL = "(lower(text) LIKE '%lf%' OR lower(text) LIKE 'r %' OR lower(text) LIKE 'r>%' OR lower(text) LIKE 'j %' OR lower(text) LIKE 'j>%' OR lower(text) LIKE '%looking for%' OR lower(text) LIKE '%recruit%' OR text LIKE '%구함%' OR text LIKE '%구해%' OR text LIKE '%모집%' OR text LIKE '%구인%')";

// Which way the line goes, as the FFXIV forums asked for ("Looking for Party" read both ways): 'join' = the writer wants
// a spot in someone's party ("LF spot in PD3", "J> Primeval Forest", "looking for a pt lv 53"); 'members' = the writer leads
// and wants people ("R> IL mage for FH", "LFM zakum", "looking for members", "lf 1 more").
export function partyMegaDirection(text) {
  const t = String(text || '').replace(/^\[[^\]]*\]\s*/, '').toLowerCase().trim();
  if (/^(?:r>|r\s|lfm\b)|\b(?:lfm|recruiting|members?|mems?|\d+\s?more)\b|구함.*(?:파티원|인원)|파티원|모집/.test(t)) return 'members';
  if (/^(?:j>|j\s)|\bspots?\b|\b(?:looking for|lf)\s?[>~<]?\s?(?:a\s)?(?:pt|party)\b|자리/.test(t)) return 'join';
  return 'members';
}
