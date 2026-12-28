// Cole aqui o objeto de configuração fornecido pelo Firebase Console.
// A configuração do Firebase para aplicações Web é pública; a segurança dos dados
// depende das regras do Firestore e da autenticação, incluídas neste projeto.
export const firebaseConfig = {
  apiKey: "COLE_SUA_API_KEY",
  authDomain: "SEU_PROJETO.firebaseapp.com",
  projectId: "SEU_PROJETO",
  storageBucket: "SEU_PROJETO.firebasestorage.app",
  messagingSenderId: "SEU_SENDER_ID",
  appId: "SEU_APP_ID"
};

export const isFirebaseConfigured = () =>
  Boolean(firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("COLE_") &&
    firebaseConfig.authDomain && !firebaseConfig.authDomain.startsWith("SEU_") &&
    firebaseConfig.projectId && firebaseConfig.projectId !== "SEU_PROJETO" &&
    firebaseConfig.appId && firebaseConfig.appId !== "SEU_APP_ID");
