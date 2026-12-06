import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import config from '../firebase-config.json';

/** 참가자와 관리자의 로그인 상태가 서로 덮어쓰지 않도록 앱 인스턴스를 나눈다. */
const cache = new Map<string, { auth: ReturnType<typeof getAuth>; db: ReturnType<typeof initializeFirestore> }>();
export function connect(name: 'main' | 'admin') {
  const hit = cache.get(name);
  if (hit) return hit;
  const app = initializeApp(config, name);
  // 일부 네트워크(학교·회사 Wi-Fi, 앱 안 브라우저, 보안 프로그램)에서는 실시간 연결(WebChannel)이 막혀 저장은 되는데 화면이 안 바뀐다.
  // 연결이 막히면 자동으로 롱폴링으로 바꿔서 그런 환경에서도 화면이 바로 넘어가게 한다.
  const conn = { auth: getAuth(app), db: initializeFirestore(app, { experimentalAutoDetectLongPolling: true }) };
  cache.set(name, conn);
  return conn;
}
export const ADMIN_EMAIL = `researcher@${config.projectId}.web.app`;
