// 화면별 시간 측정 (참가자 브라우저). 화면이 바뀔 때마다 머문 시간·탭을 떠나 있던 시간·첫 조작까지 걸린 시간을 모아 서버에 한 번 기록한다.
export interface ScreenSnap {
  key: string; shownAt: number; leftAt: number; dwellMs: number;
  /** 탭이 보이지 않았던 시간(ms) */ hiddenMs: number;
  /** 탭을 떠난 횟수 */ blurs: number;
  /** 화면이 뜬 뒤 첫 조작(선택·슬라이더·입력)까지 걸린 시간(ms), 조작이 없으면 undefined */ firstTouchMs?: number;
  /** 조작 횟수 (슬라이더 이동·선택 변경 등) */ touches: number;
}

let key = '';
let shownAt = 0;
let hiddenMs = 0;
let hiddenSince = 0;
let blurs = 0;
let firstTouch: number | undefined;
let touches = 0;

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenSince = Date.now(); blurs++; }
    else if (hiddenSince) { hiddenMs += Date.now() - hiddenSince; hiddenSince = 0; }
  });
}

export const clock = {
  /** 새 화면이 뜬 때. 이전 화면의 측정값을 돌려준다(없으면 undefined). */
  enter(next: string): ScreenSnap | undefined {
    const prev = this.snapshot();
    key = next; shownAt = Date.now(); hiddenMs = 0; blurs = 0; firstTouch = undefined; touches = 0;
    if (document.hidden) hiddenSince = shownAt; else hiddenSince = 0;
    return prev;
  },
  snapshot(): ScreenSnap | undefined {
    if (!key) return undefined;
    const now = Date.now();
    const hidden = hiddenMs + (hiddenSince ? now - hiddenSince : 0);
    return { key, shownAt, leftAt: now, dwellMs: now - shownAt, hiddenMs: hidden, blurs, firstTouchMs: firstTouch, touches };
  },
  /** 지금 화면에서 사용자가 무언가 조작했다 */
  touch() { touches++; if (firstTouch === undefined) firstTouch = Date.now() - shownAt; },
  /** 화면이 뜬 뒤 지금까지 걸린 시간(ms) = 선택까지 걸린 시간 */
  elapsed() { return shownAt ? Date.now() - shownAt : undefined; },
  firstTouchMs() { return firstTouch; },
};
