# فونت کارت فال / Fal-card fonts

فایل‌های `.ttf` فونت **وزیرمتن** در گیت نگهداری نمی‌شوند. برای گرفتنشان یک بار اجرا کنید:

```bash
npm run fetch-fonts
```

این دستور چهار وزن لازم (ExtraBold، SemiBold، Regular، Light) را از ریپوی رسمی
[rastikerdar/vazirmatn](https://github.com/rastikerdar/vazirmatn) با برچسب `v33.003`
دانلود می‌کند، درستی هر فایل را با SHA-256 بررسی می‌کند و در همین پوشه می‌گذارد.
در Docker این کار هنگام ساخت ایمیج خودکار انجام می‌شود.

اگر فونت‌ها نباشند، ربات بالا می‌آید و فقط کارت تصویری فال (🖼) غیرفعال می‌شود.

وزیرمتن با لایسنس SIL Open Font License 1.1 منتشر می‌شود ([OFL.txt](OFL.txt)).
برای فونت دلخواه خودتان، `FONT_DIR` و `FONT_FAMILY` را در `.env` تنظیم کنید.

---

The **Vazirmatn** `.ttf` files are not committed to git. Fetch them once with:

```bash
npm run fetch-fonts
```

This downloads the four weights the fal card needs (ExtraBold, SemiBold,
Regular, Light) from the official
[rastikerdar/vazirmatn](https://github.com/rastikerdar/vazirmatn) repository
at the pinned `v33.003` tag, verifies each file's SHA-256, and writes them
into this directory. Docker images do this automatically at build time.

Without the fonts the bot still starts; only the 🖼 fal image card is disabled.

Vazirmatn is licensed under the SIL Open Font License 1.1 ([OFL.txt](OFL.txt)).
To use your own font instead, set `FONT_DIR` and `FONT_FAMILY` in `.env`.
