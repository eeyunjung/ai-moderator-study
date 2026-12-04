// 대화·시간 상세 지표 (순수 함수). 어드민 화면과 CSV가 같은 계산을 쓴다.
import dialogue from '../../content/dialogue.json';
import type { Participant } from '../study/data';
import type { StoredMsg } from './export';

const GROUPS = Object.fromEntries(Object.entries(dialogue.claims).map(([id, c]) => [id, (c as { groups: Record<string, string[]> }).groups]));

const STOP = new Set(('a an and are as at be but by for from has have he her him his i if in is it its me my no not of on or our she so that the their them then there they this to was we were what when which who why will with would you your yes ok okay just like also than too very can could do does did about because think thought know really maybe actually are am been being into over under more most some any only own same such both each few other out up down off again further once here all how ' +
  '그리고 그래서 그런데 그러나 하지만 그냥 좀 너무 정말 진짜 아주 저는 제가 나는 내가 너는 네가 우리 이거 그거 저거 이건 그건 이게 그게 있어요 없어요 같아요 해요 이에요 예요 하는 하고 해서 에서 으로 그래도 근데 일단 아마 그럼 네 음 아 어').split(/\s+/));
const PARTICLE = /(은|는|이|가|을|를|에|의|도|로|와|과|에서|으로|이나|이라|라고|처럼|보다)$/;

/** 자주 나온 단어 (불용어 제외, 한국어는 끝 조사를 떼는 간단한 처리). 의미 분석이 아니라 빈도 집계다. */
export function topWords(texts: string[], n = 8): { word: string; count: number }[] {
  const count = new Map<string, number>();
  for (const t of texts) {
    for (let w of t.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (/[가-힣]/.test(w) && w.length >= 3) w = w.replace(PARTICLE, '');
      if (w.length < 2 || STOP.has(w) || /^\d+$/.test(w)) continue;
      count.set(w, (count.get(w) ?? 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([word, count]) => ({ word, count }));
}

/** 주장별로 정해 둔 주제어 묶음이 몇 번 나왔는지 */
export function keywordGroups(claimId: string, texts: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const groups = GROUPS[claimId] ?? {};
  for (const [name, kws] of Object.entries(groups)) {
    const n = texts.reduce((a, t) => a + kws.filter((k) => t.toLowerCase().includes(k.toLowerCase())).length, 0);
    if (n) out[name] = n;
  }
  return out;
}
const fmtWords = (ws: { word: string; count: number }[]) => ws.map((w) => `${w.word}(${w.count})`).join('; ');
const fmtGroups = (g: Record<string, number>) => Object.entries(g).map(([k, v]) => `${k}:${v}`).join('; ');
const s1 = (ms?: number) => (ms === undefined ? '' : +(ms / 1000).toFixed(1));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

/** 화면 이름으로 시작하는 기록을 모은다 (같은 화면을 여러 번 열었으면 합산) */
export function screenStats(p: Pick<Participant, 'screenLog'>, prefix: string, loose = false) {
  const rows = Object.entries(p.screenLog ?? {}).filter(([k]) => (loose ? k.startsWith(prefix) : k.startsWith(prefix + '_'))).map(([, v]) => v);
  if (!rows.length) return { dwell_s: '', hidden_s: '', blurs: '', first_touch_s: '', touches: '', visits: 0 };
  const first = [...rows].sort((a, b) => a.shownAt - b.shownAt)[0];
  return {
    dwell_s: s1(rows.reduce((a, r) => a + r.dwellMs, 0)),
    hidden_s: s1(rows.reduce((a, r) => a + r.hiddenMs, 0)),
    blurs: rows.reduce((a, r) => a + r.blurs, 0),
    first_touch_s: s1(first.firstTouchMs),
    touches: rows.reduce((a, r) => a + r.touches, 0),
    visits: rows.length,
  };
}

/** 한 라운드의 대화 지표: 길이, 시간, 입력 행동, 주제어 */
export function conversationStats(claimId: string, msgs: StoredMsg[], times: { openedAt?: number; moderatorAt?: number; endAt?: number }) {
  const mine = msgs.filter((m) => m.sender === 'participant');
  const theirs = msgs.filter((m) => m.sender === 'debater');
  const mod = msgs.find((m) => m.sender === 'moderator');
  const words = (xs: StoredMsg[]) => xs.reduce((a, m) => a + (m.text.trim() ? m.text.trim().split(/\s+/).length : 0), 0);
  const ty = mine.map((m) => m.typing).filter((x): x is NonNullable<StoredMsg['typing']> => !!x);
  // 토론자가 참가자 메시지 뒤 답하기까지 걸린 시간
  const delays = theirs.flatMap((m) => { const prev = msgs.filter((x) => x.sender === 'participant' && x.seq < m.seq).pop(); return prev ? [m.clientAt - prev.clientAt] : []; });
  const duration = times.openedAt !== undefined && times.endAt !== undefined ? times.endAt - times.openedAt : undefined;
  const pTexts = mine.map((m) => m.text), dTexts = theirs.map((m) => m.text);
  return {
    conv_msgs_total: msgs.length, conv_msgs_participant: mine.length, conv_msgs_debater: theirs.length,
    conv_words_participant: words(mine), conv_words_debater: words(theirs),
    conv_chars_participant: mine.reduce((a, m) => a + m.text.length, 0), conv_chars_debater: theirs.reduce((a, m) => a + m.text.length, 0),
    conv_moderator_chars: mod?.text.length ?? '',
    conv_duration_s: s1(duration),
    conv_pre_s: times.openedAt !== undefined && times.moderatorAt !== undefined ? s1(times.moderatorAt - times.openedAt) : '',
    conv_post_s: times.moderatorAt !== undefined && times.endAt !== undefined ? s1(times.endAt - times.moderatorAt) : '',
    first_participant_msg_s: mine.length && times.openedAt !== undefined ? s1(mine[0].clientAt - times.openedAt) : '',
    participant_compose_s_mean: s1(avg(ty.map((x) => x.composeMs))),
    participant_latency_s_mean: s1(avg(ty.flatMap((x) => (x.latencyMs !== undefined ? [x.latencyMs] : [])))),
    participant_keys: ty.reduce((a, x) => a + x.keys, 0), participant_deletes: ty.reduce((a, x) => a + x.deletes, 0), participant_pastes: ty.reduce((a, x) => a + x.pastes, 0),
    debater_reply_delay_s_mean: s1(avg(delays)),
    ai_msgs_llm: theirs.filter((m) => m.src === 'llm').length + (mod?.src === 'llm' ? 1 : 0),
    ai_msgs_rules: theirs.filter((m) => m.src === 'rules').length + (mod?.src === 'rules' ? 1 : 0),
    debater_acts: theirs.map((m) => (m.act ?? '').split(':')[0]).join('>'),
    keyword_groups_participant: fmtGroups(keywordGroups(claimId, pTexts)),
    keyword_groups_debater: fmtGroups(keywordGroups(claimId, dTexts)),
    top_words_participant: fmtWords(topWords(pTexts)),
    top_words_debater: fmtWords(topWords(dTexts)),
  };
}
