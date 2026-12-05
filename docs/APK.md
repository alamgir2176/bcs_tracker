# অ্যান্ড্রয়েড APK বানানো (স্টোরে পাবলিশ ছাড়া)

সোপানিকা একটি PWA। PWABuilder দিয়ে একে TWA (Trusted Web Activity) APK বানানো যায়। APK আসলে এই সাইটটাই খোলে, তাই সাইটে আপডেট দিলে অ্যাপও আপডেট হয়। ওয়েব সংস্করণ আগের মতোই চলবে।

## ধাপ

1. সাইট ডেপ্লয় হয়ে থাকতে হবে (`https://sopanika.vercel.app`) এবং রিপো (বা অন্তত Vercel ডেপ্লয়) চালু থাকতে হবে।
2. https://www.pwabuilder.com এ গিয়ে সাইটের ঠিকানা দিন। ম্যানিফেস্ট ও সার্ভিস ওয়ার্কার ঠিক থাকলে স্কোর ভালো আসবে।
3. **Package for stores → Android** বেছে নিন।
   - Package ID: যেমন `app.vercel.sopanika` (একবার ঠিক করলে আর বদলাবেন না)।
   - App name: সোপানিকা, Version: 1.0.0 (প্রতিবার নতুন APK দিলে version code বাড়াবেন)।
   - Signing key: **New** বেছে নিন। ডাউনলোডে আসা `signing.keystore` ফাইল ও পাসওয়ার্ড **নিরাপদ জায়গায় ব্যাকআপ রাখুন**। হারালে একই অ্যাপের আপডেট দেওয়া যাবে না। এই ফাইল কখনো GitHub এ তুলবেন না।
4. জিপ নামান। ভেতরে `.apk` (সরাসরি ইনস্টল), `.aab` (স্টোরের জন্য) এবং `assetlinks.json` থাকবে।

## assetlinks.json (ঠিকানা বার লুকানোর জন্য)

TWA তে ব্রাউজারের ঠিকানা বার লুকাতে হলে সাইট প্রমাণ করতে হয় যে এই অ্যাপ তারই।

1. জিপে পাওয়া `assetlinks.json` এর `sha256_cert_fingerprints` মানটি নিন।
2. রিপোর `.well-known/assetlinks.json` ফাইলে বসান (এখন ফাইলটি ফাঁকা `[]`)। ফরম্যাট:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "app.vercel.sopanika",
    "sha256_cert_fingerprints": ["AA:BB:..."]
  }
}]
```

3. কমিট করে ডেপ্লয় করুন। `https://sopanika.vercel.app/.well-known/assetlinks.json` ব্রাউজারে খুলে দেখুন।
4. মিল না থাকলে অ্যাপ চলবে, তবে উপরে ঠিকানা বার দেখাবে।

## ইনস্টল

- APK ফোনে পাঠিয়ে খুলুন। "অজানা উৎস থেকে ইনস্টল" অনুমতি দিতে হবে এবং Play Protect সতর্কতা আসতে পারে (স্টোর ছাড়া অ্যাপে স্বাভাবিক)।
- পোর্টফোলিওতে APK ফাইলের লিংক দিলে ডাউনলোডের পাশে ইনস্টল ধাপ লিখে দেওয়া ভালো।
- Google লগইন TWA তে ব্রাউজারের মতোই কাজ করে। প্রথমবার ফোনে একবার পরীক্ষা করে নিন।

## বন্ধ করা (kill switch)

- APK সাইটের ভেতরের জিনিস দেখায়। সাইট নামিয়ে দিলে (Vercel প্রজেক্ট ডিলিট বা পজ) অ্যাপও কাজ করা বন্ধ করবে।
- শুধু নতুন লগইন বন্ধ করতে চাইলে Firebase Console → Authentication → Sign-in method এ Google বন্ধ করুন।
- ডেটা সহ সব বন্ধ করতে Firestore নিয়মে `allow read, write: if false;` দিন।

## অন্য স্টোর

- Samsung Galaxy Store: বিক্রেতা অ্যাকাউন্ট (বিনামূল্যে, যাচাই লাগে) করে `.apk` বা `.aab` আপলোড দিতে হয়। গোপনীয়তা নীতির ঠিকানা চায়: `https://sopanika.vercel.app/privacy.html`।
- Amazon Appstore (Android) বন্ধ হয়ে গেছে বলে আমার জানা আছে। আপলোডের আগে বর্তমান অবস্থা যাচাই করুন।
- Google Play তে ২০২৩ এর পরের নতুন ব্যক্তিগত ডেভেলপার অ্যাকাউন্টে ১২ জন টেস্টার ১৪ দিন লাগে, তাই সেটা আপাতত বাদ।
