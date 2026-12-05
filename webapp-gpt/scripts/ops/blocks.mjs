import { randomInt } from 'node:crypto';

export const CONDITIONS = ['neutral', 'pro_participant', 'pro_debater'];

const shuffleIn = (xs, rand) => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
};

/** 참가자 간 설계: 블록 크기 3과 6을 섞은 블록 무작위 배정 목록 */
export function blockList(n, rand = (max) => randomInt(max)) {
  const out = [];
  while (out.length < n) {
    const reps = 1 + rand(2);
    out.push(...shuffleIn(Array.from({ length: reps }, () => CONDITIONS).flat(), rand));
  }
  return out;
}

const PERMUTATIONS = CONDITIONS.flatMap((a) => CONDITIONS.filter((b) => b !== a).map((b) => [a, b, CONDITIONS.find((c) => c !== a && c !== b)]));

/** 참가자 내 설계: 6가지 순서를 한 블록으로 섞어 쓴다. 6명마다 모든 순서가 한 번씩 나온다. */
export function orderList(n, rand = (max) => randomInt(max)) {
  const out = [];
  while (out.length < n) out.push(...shuffleIn(PERMUTATIONS.map((p) => [...p]), rand));
  return out;
}

/** 주장 목록(pool)에서 슬롯마다 3개를 겹치지 않게 고른다. 슬롯이 이어질수록 모든 주장이 같은 횟수로 나온다. */
export function claimList(n, pool, rand = (max) => randomInt(max)) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const start = (i * 3) % pool.length;
    out.push(shuffleIn([0, 1, 2].map((k) => pool[(start + k) % pool.length]), rand));
  }
  return out;
}

/** 슬롯 n개: 배정 방식(참가자 간·내)과 주장 세 개를 모두 미리 정해 둔다. 어떤 방식이 선택돼도 쓸 수 있다. */
export function buildSlots(n, pool, rand) {
  const single = blockList(n, rand);
  const order = orderList(n, rand);
  const claims = claimList(n, pool, rand);
  return Array.from({ length: n }, (_, i) => ({ single: single[i], order: order[i], claimIds: claims[i] }));
}
