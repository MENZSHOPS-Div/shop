/* =========================================================
   Hero banner crossfade — ใช้ร่วมกันทุกหน้า
   แก้รายการภาพที่ไฟล์นี้ไฟล์เดียว ทุกหน้าจะเปลี่ยนตามกัน
   ========================================================= */
(function () {
    // ===== ตั้งค่า: ชื่อไฟล์ภาพในโฟลเดอร์ image/ (เพิ่ม/ลด/สลับลำดับได้) =====
    var BANNER_IMAGES = [
        'image/banner-1.jpg',
        'image/banner-2.jpg',
        'image/banner-3.jpg',
        'image/banner-4.jpg'
    ];
    var INTERVAL_MS = 5000;   // เปลี่ยนภาพทุกกี่มิลลิวินาที (5000 = 5 วินาที)
    var FADE_MS = 1500;       // ต้องเท่ากับ transition ของ .hero-slide ใน css/hero-banner.css
    // =======================================================================

    var box = document.getElementById('heroSlides');
    if (!box) return;

    // โหลดภาพก่อน เก็บเฉพาะภาพที่มีไฟล์จริง (ถ้ายังไม่ได้ใส่ไฟล์ จะใช้พื้นหลังเดิม bg.png)
    var loaded = [];
    var pending = BANNER_IMAGES.length;

    BANNER_IMAGES.forEach(function (src, i) {
        var img = new Image();
        img.onload = function () { loaded[i] = src; done(); };
        img.onerror = function () { done(); };
        img.src = src;
    });

    function done() {
        if (--pending > 0) return;
        start(loaded.filter(Boolean));
    }

    function start(list) {
        if (!list.length) return;

        var slides = list.map(function (src) {
            var d = document.createElement('div');
            d.className = 'hero-slide';
            d.style.backgroundImage = 'url("' + src + '")';
            box.appendChild(d);
            return d;
        });

        var current = 0;
        slides[0].classList.add('active');
        if (slides.length < 2) return;

        setInterval(function () {
            var old = slides[current];
            current = (current + 1) % slides.length;

            old.classList.remove('active');
            old.classList.add('prev');
            slides[current].classList.add('active');

            setTimeout(function () { old.classList.remove('prev'); }, FADE_MS + 100);
        }, INTERVAL_MS);
    }
})();
