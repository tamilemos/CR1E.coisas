/* CR1E em casa · conexão com o Firebase (login e banco de dados do time).
   A chave pública vem de ../app/config.js. Quem protege os dados são as regras do Firestore
   (firebase/firestore.rules, bloco "CR1E em casa"): só lê e escreve quem confirmou o e-mail,
   teve o e-mail liberado pela Tami e pegou um perfil do time. Tudo fica em emcasa/cr1e/... */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, getDocs, setDoc, deleteDoc, collection, onSnapshot, query, where, writeBatch } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const cfg = window.CR1E_CONFIG && window.CR1E_CONFIG.firebase;
if (!cfg) throw new Error('CR1E em casa: configuração do Firebase ausente');
const app = initializeApp(cfg);
const auth = getAuth(app);
auth.languageCode = 'pt-BR';
const fs = getFirestore(app);

const WS = ['emcasa', 'cr1e'];
const ADMIN = 'tami@cr1e.co';
const back = { url: location.origin + '/emcasa/' };
const ref = (path) => doc(fs, ...WS, ...path.split('/'));
const snap = (s) => ({ id: s.id, exists: s.exists(), data: () => s.data() });
const me = () => auth.currentUser;

/* mesma forma usada pelo painel: db.doc('cards/x').set(), db.collection('cards').onSnapshot() */
const db = {
  doc(path) {
    const r = ref(path);
    return {
      onSnapshot: (cb, er) => onSnapshot(r, (s) => cb(snap(s)), er),
      set: (v) => setDoc(r, v),
      delete: () => deleteDoc(r),
      get: () => getDoc(r).then(snap),
    };
  },
  collection(name) {
    const r = collection(fs, ...WS, name);
    return { onSnapshot: (cb, er) => onSnapshot(r, (s) => cb({ docs: s.docs.map(snap), metadata: s.metadata }), er) };
  },
};

window.FB = {
  db,
  onAuth: (cb) => onAuthStateChanged(auth, cb),
  user: me,
  isAdmin: () => !!me() && me().emailVerified && (me().email || '').toLowerCase() === ADMIN,
  signIn: (e, p) => signInWithEmailAndPassword(auth, e, p),
  async signUp(e, p) {
    const c = await createUserWithEmailAndPassword(auth, e, p);
    await sendEmailVerification(c.user, back).catch(() => {});
    return c;
  },
  sendVerify: () => sendEmailVerification(me(), back),
  async reloadUser() { if (!me()) return null; await me().reload(); await me().getIdToken(true); return me(); },
  reset: (e) => sendPasswordResetEmail(auth, e, back),
  signOut: () => signOut(auth),

  /* perfil já escolhido por esta conta (ou '') */
  async member() { const s = await getDoc(doc(fs, ...WS, 'membros', me().uid)); return s.exists() ? String(s.data().pid || '') : ''; },
  /* perfis que esta conta pode pegar: o da Tami (só a administradora) e os liberados para o e-mail dela */
  async options() {
    const out = [];
    if (window.FB.isAdmin()) out.push({ id: 'tami', nome: 'Tami' });
    const email = (me().email || '').toLowerCase();
    const q = await getDocs(query(collection(fs, ...WS, 'acesso'), where('email', '==', email)));
    q.forEach((d) => { if (!out.some((o) => o.id === d.id)) out.push({ id: d.id, nome: String(d.data().nome || d.id) }); });
    return out;
  },
  /* pega o perfil: as duas gravações entram juntas ou nenhuma entra */
  async claim(pid) {
    const u = me(), ts = Date.now(), b = writeBatch(fs);
    b.set(doc(fs, ...WS, 'claims', pid), { id: pid, uid: u.uid, ts });
    b.set(doc(fs, ...WS, 'membros', u.uid), { pid, ts });
    await b.commit();
  },
  async unclaim(pid) {
    const b = writeBatch(fs);
    b.delete(doc(fs, ...WS, 'claims', pid));
    b.delete(doc(fs, ...WS, 'membros', me().uid));
    await b.commit();
  },
  /* só a administradora: solta o perfil de outra pessoa */
  async release(pid, uid) {
    const b = writeBatch(fs);
    b.delete(doc(fs, ...WS, 'claims', pid));
    b.delete(doc(fs, ...WS, 'membros', uid));
    await b.commit();
  },
  /* e-mails liberados (lista só para quem é do time) */
  async access() { const o = {}; (await getDocs(collection(fs, ...WS, 'acesso'))).forEach((d) => { o[d.id] = d.data(); }); return o; },
  setAccess: (pid, v) => setDoc(doc(fs, ...WS, 'acesso', pid), { email: String(v.email || '').toLowerCase().slice(0, 200), nome: String(v.nome || '').slice(0, 80) }),
  delAccess: (pid) => deleteDoc(doc(fs, ...WS, 'acesso', pid)),
  /* sonda: um caminho que as regras novas fecham para todo mundo. Se abrir, as regras ainda não foram publicadas. */
  async rulesOpen() { try { await getDoc(doc(fs, 'emcasa_sonda', 'x')); return true; } catch (e) { return false; } },
};
dispatchEvent(new Event('fb-ready'));
