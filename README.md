# 부경 카페랭크

부경대 주변 카페 음료 최저가 비교 웹 앱입니다. 설치 없이 Vercel 주소로 접속하는 정적 앱이며, 화면은 React CDN, 데이터는 Firebase Realtime Database를 사용합니다.

## GitHub에 올릴 폴더

`zzzz` 폴더 안의 파일만 GitHub 저장소에 올리면 됩니다.

## Firebase 설정

`firebase-config.js`에 Realtime Database 주소가 들어 있습니다.

```js
databaseURL: "https://zzzz-21d91-default-rtdb.firebaseio.com"
```

Firebase Console > Realtime Database > Rules에 `database.rules.json` 내용을 붙여 넣고 게시하세요.

처음 접속했을 때 `/cafes` 데이터가 비어 있으면 앱이 `seed-cafes.json`의 기본 카페 6곳을 한 번만 저장합니다. 이미 `/cafes` 데이터가 있으면 덮어쓰지 않습니다.

## Vercel 배포

1. GitHub에 `zzzz` 폴더 파일을 업로드합니다.
2. Vercel에서 New Project로 GitHub 저장소를 연결합니다.
3. 저장소 루트가 `zzzz`가 아니면 Root Directory를 `zzzz`로 설정합니다.
4. Framework Preset은 Other로 둡니다.
5. Build Command는 비워두고 Output Directory는 `.`로 둡니다.

## 관리자 입장

- 아이디: `0608`
- 비밀번호: `0608`

이 로그인은 요청한 대로 앱 안에서만 확인하는 간단 로그인입니다. Firebase 보안 규칙 수준의 강한 관리자 인증은 Firebase Authentication을 붙일 때 별도로 강화할 수 있습니다.
