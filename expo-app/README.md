# إدارة الشقق — تطبيق الجوال (Expo Go & EAS Standalone iOS / Android)

تطبيق جوال أصلي (React Native + Expo SDK 58) متصل مباشرة بنفس قاعدة بيانات **Firebase Firestore** ونظام المصادقة **Firebase Auth** وخادم الإشعارات الموجود في المشروع.

---

## 1. التشغيل المباشر على Expo Go (للآيفون والأندرويد)

1. ثبّت تطبيق **Expo Go** على جوالك:
   - iPhone: من App Store
   - Android: من Google Play
2. حمّل مجلد التطبيق (`expo-app`) على جهازك ثم نفّذ:
   ```bash
   cd expo-app
   npm install
   npx expo start --tunnel
   ```
   *(إذا كان الجوال والكمبيوتر على نفس شبكة الواي فاي يمكنك استخدام `npx expo start --clear`)*
3. امسح رمز **QR Code** بكاميرا الآيفون أو من داخل تطبيق **Expo Go** على الأندرويد ليعمل التطبيق فوراً بكامل ميزاته.

---

## 2. البناء المستقل (EAS Build) للأندرويد والآيفون + الإشعارات الكاملة

إذا أردت لاحقاً إصدار نسخة مستقلة (APK للأندرويد أو IPA للآيفون) مع إشعارات الخلفية الكاملة:

1. اربط المجلد بحسابك في Expo مرة واحدة فقط:
   ```bash
   cd expo-app
   npx eas-cli login
   npx eas-cli init
   ```
2. بناء نسخة Android APK:
   ```bash
   npx eas-cli build -p android --profile preview
   ```
   *(لتفعيل إشعارات الخلفية البعيدة على أندرويد في النسخة المستقلة، أضف مفتاح Firebase عبر `npx eas-cli credentials -p android`)*
3. بناء نسخة iPhone:
   ```bash
   npx eas-cli build -p ios --profile preview
   ```
   *(أو لمحاكي الآيفون عبر `--profile preview-simulator`، وللمتاجر عبر `--profile production`)*
