// The App Check debug provider reads this global (firebase.google.com/docs/app-check/web/debug-provider).
declare global {
  var FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string | undefined;
}

export {};
