import { initializeApp } from "firebase/app";

// Public Web SDK identifiers for HTA Web. Never import server credentials here.
const web = {
  projectId: "hta-assistant",
  authDomain: "hta-assistant.firebaseapp.com",
  appId: "1:634927311225:web:b024ada1fc28674c94e7a8",
  messagingSenderId: "634927311225",
  storageBucket: "hta-assistant.firebasestorage.app",
};

export function htaFirebase(apiKey: string) {
  if (!/^AIza[\w-]{35}$/.test(apiKey)) throw Error("Invalid Firebase web configuration");
  return initializeApp({ ...web, apiKey }, "hta-web");
}
