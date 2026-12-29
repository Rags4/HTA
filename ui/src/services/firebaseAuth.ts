import { browserSessionPersistence, browserPopupRedirectResolver, initializeAuth } from "firebase/auth";
import { htaFirebase } from "./firebase";

export const auth = initializeAuth(htaFirebase(import.meta.env.VITE_FIREBASE_WEB_API_KEY), {
  persistence: browserSessionPersistence,
  popupRedirectResolver: browserPopupRedirectResolver,
});
