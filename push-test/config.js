// Firebase web settings for the push test. These are public by design (every Firebase web app ships them);
// the private service-account key never goes here, only in the test script's Script Properties.
self.FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: ''
};
// Firebase console > Project settings > Cloud Messaging > Web Push certificates > Key pair (the public key).
self.VAPID_KEY = '';
