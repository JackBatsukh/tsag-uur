# Tsag-uur

Монголын иргэн, малчин, тариаланчид зориулсан цаг агаарын вэб апп. Зөвхөн бодит өгөгдөл ашиглана; шинэ мэдээ татагдахгүй бол сүүлийн бодит мэдээг огноотой нь "хуучирсан" гэж харуулна. Аль ч анхааруулга нь загварын тооцоо бөгөөд албан ёсны сэрэмжлүүлэг биш.

## Горимууд

- `/` — **Иргэн.** NOAA GFS (Open-Meteo) урьдчилсан мэдээний газрын зураг: температур, салхи, хур тунадас, цас, чийгшил, даралт, салхины урсгал, 24+ цагийн гулсуур. Гар утсанд анхдагчаар **Хөнгөн горим** (MapLibre ачаалахгүй).
- `/herder` — **Малчин.** SOS, алга болсон мал (санамсаргүй тоогүй аналитик тооцоо, үндсэн газрын зураг дээр бүсээр), сураггүй хүн (салхиар байршил таахгүй), NASA FIRMS галын цэг, цаг агаар, замын хоёр цэгийн мэдээ.
- `/farmer` — **Тариаланч.** Талбай бүрийн Open-Meteo урьдчилсан мэдээн дээрх хяруу, шүршлэг, тариалалт, хураалт, усалгаа, салхины зөвлөмж (босго `src/features/farmer-mode/farm-rules.ts`).
- `/alerts` — **Анхааруулга.** Зам, мал, тариалангийн аюултай цаг агаарыг 3 хүртэл байршилд Web Push-оор авах (дүрэм `src/features/alerts/alert-rules.ts`).

Байршлыг утасны GPS эсвэл аппд багтсан газрын нэрийн жагсаалтаас (GeoNames, CC BY 4.0) сонгоно; координат бичих шаардлагагүй. Ноорог, байршил зэрэг хувийн мэдээлэл зөвхөн утсанд хадгалагдана. Мэдэгдэл асаасан үед л ~5 км бөөрөнхийлсөн байршил серверт хадгалагдана.

## Шаардлага

- Node.js 24, npm
- WebGL2 дэмждэг browser (бүрэн газрын зурагт)

## Локал хөгжүүлэлт

```bash
npm install
cp .dev.vars.example .dev.vars   # push/FIRMS түлхүүр хэрэгтэй бол бөглөнө
npm run db:migrate:local
npm run preview                  # next build + wrangler dev → http://127.0.0.1:8787
```

UI-г HMR-тэй засахдаа `npm run dev` (:3000) ажиллуулна; `/api/*` нь ажиллаж буй `wrangler dev` (:8787) руу дамжина. **Анхааруулга:** `npm run dev`-ийн Lighthouse оноо бодит биш (React-ийн хөгжүүлэлтийн хувилбар, HMR). Хурдыг `npm run preview` дээр, нэмэлтгүй (extension-гүй / incognito) хөтчөөр хэмжинэ.

## Байршуулалт (Cloudflare)

Бүх backend нэг Cloudflare Worker дээр (Free plan): Static Assets, D1, R2, KV, Durable Objects. Алхмуудыг [`CLOUDFLARE.md`](./CLOUDFLARE.md)-аас харна уу.

## Тохиргоо

Бүх түлхүүр зөвхөн серверт (`wrangler secret put`, локалд `.dev.vars`); [`.dev.vars.example`](./.dev.vars.example)-г үзнэ үү.

- `NASA_FIRMS_MAP_KEY` (secret) — галын цэг.
- `VAPID_PRIVATE_KEY` (secret), `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` (`wrangler.jsonc` vars) — Web Push мэдэгдэл. Шалгалтыг Worker-ийн cron 15 минут тутам ажиллуулна.

Түлхүүргүй үед тухайн боломж "тохируулаагүй" гэж шударгаар хэлнэ; хуурамч өгөгдөл үүсгэхгүй.

## Шалгалтууд

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run perf:lifecycle
npm run perf:lighthouse
```

Performance шалгалтууд production build шаарддаг. Тодорхой замыг шалгахдаа PowerShell дээр `$env:TSAG_UUR_PERF_PATH='/herder'` тохируулна.

## Суурь зураг

Хөгжүүлэлтийн суурь зураг нь attribution бүхий OpenStreetMap Standard raster endpoint. Энэ нь SLA-гүй, best-effort үйлчилгээ тул олон хэрэглэгчтэй орчинд Монголын OSM vector tile-ийг (Planetiler/PMTiles) өөрсдөө host хийхээр төлөвлөсөн.

Архитектур ба өгөгдлийн урсгалыг [`PROJECT_ARCHITECTURE.md`](./PROJECT_ARCHITECTURE.md), өөрчлөлт ба устгасан зүйлсийн жагсаалтыг [`REPORT.md`](./REPORT.md)-ээс харна уу.
