// Firestore REST (참가자 본인의 로그인 토큰으로만 읽는다). 보안 규칙이 본인 여부와 토큰 진위를 검증한다.
const base = (project) => `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;

export function fromFs(v) {
  if (v === undefined || v === null) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(fromFs);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, fromFs(x)]));
  return undefined;
}
const doc = (d) => Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, x]) => [k, fromFs(x)]));

async function get(project, token, path) {
  const r = await fetch(`${base(project)}/${path}`, { headers: { authorization: `Bearer ${token}` } });
  return r.ok ? doc(await r.json()) : null;
}
export const getParticipant = (project, token, uid) => get(project, token, `participants/${uid}`);
export const getPublicConfig = (project, token) => get(project, token, 'config/public');

/** 한 라운드의 메시지를 seq 순서로 */
export async function getMessages(project, token, uid, round) {
  const r = await fetch(`${base(project)}/participants/${uid}:runQuery`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'messages' }], where: { fieldFilter: { field: { fieldPath: 'trial' }, op: 'EQUAL', value: { integerValue: String(round) } } } } }),
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return rows.filter((x) => x.document).map((x) => doc(x.document)).sort((a, b) => a.seq - b.seq);
}
