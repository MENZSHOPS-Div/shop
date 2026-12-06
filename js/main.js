/* =====================================================
   MENZSHOPS — main.js
   ส่วนที่ 1: ข้อมูลสินค้า  2: ตะกร้า (localStorage)  3: Navbar/Footer
   4: Reveal/Counter/ToTop  5: ร้านค้า  6: ชำระเงิน  7: จดหมายข่าว
   ===================================================== */
const FALLBACK = [
  { id: 1, cat: 'perfume', name: 'Noir Sovereign', desc: 'น้ำหอมกลิ่นไม้และหนัง ติดทนกว่า 10 ชั่วโมง', price: 2490, img: 'perfume1' },
  { id: 2, cat: 'perfume', name: 'Smooth Amber', desc: 'กลิ่นอำพันนุ่มนวล เหมาะกับทุกโอกาส', price: 1890, img: 'perfume2' },
  { id: 3, cat: 'perfume', name: 'Strong Oud Edition', desc: 'เข้มข้น หนักแน่น สำหรับคืนพิเศษ', price: 3290, img: 'perfume3' },
  { id: 4, cat: 'vitamin', name: 'Vigor Daily Complex', desc: 'วิตามินรวมสำหรับผู้ชาย 60 เม็ด บำรุงพลังงานทั้งวัน', price: 890, img: 'vitamin1' },
  { id: 5, cat: 'vitamin', name: 'Zinc & Maca Strong', desc: 'ซิงก์และมาค่า ช่วยบำรุงสมรรถภาพและความสดชื่น', price: 1190, img: 'vitamin2' },
  { id: 6, cat: 'vitamin', name: 'Omega-3 Heart Care', desc: 'น้ำมันปลาโอเมก้า 3 ดูแลหัวใจและสมอง', price: 690, img: 'vitamin3' },
  { id: 7, cat: 'spa', name: 'Cedar Spa Gel', desc: 'เจลสปาสำหรับผู้ชาย กลิ่นซีดาร์ ผ่อนคลายกล้ามเนื้อ', price: 590, img: 'spa1' },
  { id: 8, cat: 'spa', name: 'Charcoal Detox Gel', desc: 'เจลชาร์โคลทำความสะอาดล้ำลึก ผิวสะอาดสดชื่น', price: 490, img: 'spa2' },
  { id: 9, cat: 'spa', name: 'Black Pepper Warm Gel', desc: 'เจลสปาให้ความอุ่นสบาย กลิ่นพริกไทยดำ', price: 650, img: 'spa3' }
];
const CATS = { perfume: 'น้ำหอม', vitamin: 'วิตามินบำรุง', spa: 'เจลสปา' };
const $ = (s, r = document) => r.querySelector(s);
const baht = n => '฿' + n.toLocaleString('th-TH');
const imgUrl = (seed, w = 600) => `https://picsum.photos/seed/${seed}/${w}/${w}`;

/* ---- 1.1) เชื่อมต่อ Google Sheet ผ่าน Apps Script ----
   วาง URL ของ Web app (ลงท้ายด้วย /exec) ที่ได้จากการ Deploy ไว้ที่นี่ */
const API_URL = 'https://script.google.com/macros/s/AKfycbyiGILsALhxbVJOjQ3YLTOcJYKYoZPkgS6APjC-rEC_G36_oixCyF-2UpTNq0EoEN_4-g/exec';
const NOIMG = 'https://placehold.co/600x600/2b2726/D6A24A?text=MENZSHOPS';
let PRODUCTS = [];
const find = id => PRODUCTS.find(p => p.id === String(id));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// รูปเสียหรือโหลดไม่ได้ -> ใช้รูปสำรอง
document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && !t.dataset.f) { t.dataset.f = 1; t.src = NOIMG; } }, true);
// แปลงลิงก์แชร์ของ Google Drive ให้เป็นลิงก์รูปที่แสดงบนเว็บได้
const driveImg = u => { const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]+)/); return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800` : u; };
// คอลัมน์ img ในชีตใส่แค่ชื่อไฟล์ (เช่น noir.jpg) -> ชี้ไปที่โฟลเดอร์ img/ ของโปรเจกต์
// ถ้าเป็นลิงก์เต็ม (http...) หรือขึ้นต้นด้วย img/ อยู่แล้ว จะใช้ตามนั้น
const IMG_DIR = 'img/';
const imgPath = v => {
  const f = String(v ?? '').trim(); if (!f) return NOIMG;
  if (/^(https?:)?\/\//.test(f)) return driveImg(f);
  if (f.startsWith(IMG_DIR) || f.startsWith('/')) return encodeURI(f);
  return IMG_DIR + encodeURI(f.replace(/^\.?\//, ''));
};
// แปลงแถวจากชีต {id,img,name,price,description,type,qty} ให้เป็นรูปแบบที่หน้าเว็บใช้
const normalize = r => ({
  id: String(r.id).trim(), name: String(r.name ?? '').trim(),
  price: Number(String(r.price).replace(/,/g, '')) || 0,
  description: String(r.description ?? ''), type: String(r.type ?? '').trim() || 'อื่นๆ',
  img: imgPath(r.img), qty: Number(r.qty) || 0
});
let LOAD_FAILED = false;
async function loadProducts() {
  const KEY = 'menz_products', TTL = 5 * 60 * 1000;           // แคชในแท็บ 5 นาที: ข้ามหน้าไม่ต้องรอ Apps Script ซ้ำ
  const toRows = list => list.map(p => ({ id: String(p.id), name: p.name, price: p.price, description: p.desc, type: CATS[p.cat], img: imgUrl(p.img), qty: 20 }));
  if (API_URL.startsWith('PASTE')) { PRODUCTS = toRows(FALLBACK); return; }   // โหมดเดโม่เมื่อยังไม่ใส่ URL
  let cached = null; try { cached = JSON.parse(sessionStorage.getItem(KEY)); } catch { }
  if (cached && Date.now() - cached.t < TTL) { PRODUCTS = cached.d; return; }
  try {
    const res = await fetch(API_URL); if (!res.ok) throw new Error('HTTP ' + res.status);
    const rows = await res.json(); if (!Array.isArray(rows)) throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
    PRODUCTS = rows.filter(r => String(r.id).trim() && r.name).map(normalize);
    try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: PRODUCTS })); } catch { }
  } catch (err) {
    console.error('โหลดสินค้าจาก Google Sheet ไม่สำเร็จ:', err);
    if (cached) PRODUCTS = cached.d;                    // ใช้แคชเก่าดีกว่าไม่มีอะไรเลย
    else { PRODUCTS = []; LOAD_FAILED = true; }        // ไม่แสดงสินค้าปลอม ให้แจ้งผู้ใช้แทน
  }
}

/* ---- 2) ตะกร้าสินค้า เก็บใน localStorage (ห่อ try/catch กันกรณีถูกปิด) ---- */
const Cart = {
  get() { try { return (JSON.parse(localStorage.getItem('menz_cart')) || []).map(i => ({ id: String(i.id), qty: i.qty })) } catch { return [] } },
  save(c) { try { localStorage.setItem('menz_cart', JSON.stringify(c)) } catch { } updateBadge() },
  add(id) { return this.change(id, 1) },
  // เปลี่ยนจำนวน; คืนค่า false เมื่อเกินจำนวนคงเหลือ (qty จากชีต)
  change(id, d) {
    id = String(id); const c = this.get(); let i = c.find(x => x.id === id); const p = find(id);
    if (!i && d > 0) { i = { id, qty: 0 }; c.push(i) }
    if (!i) return false;
    if (d > 0 && p && i.qty + d > p.qty) { toast(p.qty > 0 ? `สินค้านี้เหลือเพียง ${p.qty} ชิ้น` : 'สินค้าหมดแล้ว'); return false }
    if (d < 0 && i.qty + d <= 0 && !confirm('ต้องการลบสินค้านี้ออกจากตะกร้าหรือไม่?')) return false;
    i.qty += d; this.save(c.filter(x => x.qty > 0)); return true
  },
  clear() { this.save([]) },
  items() { return this.get().filter(i => find(i.id)) },   // เฉพาะรายการที่ยังมีอยู่ในชีต
  total() { return this.items().reduce((s, i) => s + find(i.id).price * i.qty, 0) }
};
function updateBadge() { const n = Cart.get().reduce((s, i) => s + i.qty, 0); document.querySelectorAll('.cart-badge').forEach(b => b.textContent = n); drawDrawer(); dispatchEvent(new Event('cartchange')) }

/* ---- 3) Navbar + Footer ถูกฉีดด้วย JS เพื่อไม่ต้องแก้ซ้ำทุกหน้า ---- */
function renderChrome() {
  const page = location.pathname.split('/').pop() || 'index.html';
  const act = f => page === f ? 'active' : '';
  $('#nav').innerHTML = `
  <nav class="navbar navbar-expand-lg navbar-menz fixed-top"><div class="container">
    <a class="navbar-brand brand" href="index.html">MENZ<span>SHOPS</span></a>
    <button class="cart-btn order-lg-last ms-auto ms-lg-2 me-2 me-lg-0" data-bs-toggle="offcanvas" data-bs-target="#cartDrawer" aria-label="เปิดตะกร้าสินค้า">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg>
      <span class="cart-badge">0</span></button>
    <button class="navbar-toggler" data-bs-toggle="collapse" data-bs-target="#menu" aria-label="เปิดเมนู"><span class="navbar-toggler-icon"></span></button>
    <div class="collapse navbar-collapse" id="menu"><ul class="navbar-nav ms-auto align-items-lg-center">
      <li class="nav-item"><a class="nav-link ${act('index.html')}" href="index.html">หน้าแรก</a></li>
      <li class="nav-item"><a class="nav-link ${act('shop.html')}" href="shop.html">ร้านค้า</a></li>
      <li class="nav-item"><a class="nav-link ${act('ship.html')}" href="ship.html"> การจัดส่ง</a></li>
      <li class="nav-item text-danger "><a class="nav-link ${act('Dashboard.html')}" href="Dashboard.html">admin</a></li>
    </ul></div></div></nav>`;
  $('#foot').innerHTML = `
  <footer class="footer"><div class="container d-flex flex-wrap justify-content-between align-items-center gap-2">
    <small>© 2026 MENZSHOPS — ร้านค้าสำหรับสุภาพบุรุษ</small>
    <div class="social">
      <a href="https://facebook.com" aria-label="Facebook">f</a>
      <a href="https://instagram.com" aria-label="Instagram">ig</a>
      <a href="https://line.me" aria-label="LINE">L</a>
      <a href="https://youtube.com" aria-label="YouTube">▶</a>
    </div></div></footer>
  <div class="offcanvas offcanvas-end cart-drawer" tabindex="-1" id="cartDrawer" aria-labelledby="cartTitle">
    <div class="offcanvas-header"><h2 class="h4 m-0" id="cartTitle">ตะกร้าสินค้า</h2><button class="btn-close btn-close-white" data-bs-dismiss="offcanvas" aria-label="ปิด"></button></div>
    <div class="offcanvas-body" id="drawerList"></div>
    <div class="drawer-foot"><div class="d-flex justify-content-between fs-5 mb-3"><b>รวม</b><b class="price" id="drawerTotal"></b></div>
      <a href="checkout.html" class="btn btn-brass w-100">ไปชำระเงิน</a></div>
  </div>
  <a class="line-float" href="https://lin.ee/aRPDrkm" aria-label="ติดต่อแอดมินทาง LINE"><img src="https://img2.pic.in.th/pic/admin-contact-1.png" alt="LINE" data-f="1"></a>
  <button id="toTop" aria-label="กลับขึ้นด้านบน">↑</button>
  <div class="toast-container position-fixed bottom-0 start-0 p-3"><div id="toast" class="toast plate text-bg-dark"><div class="toast-body" id="toastMsg"></div></div></div>`;
  $('#drawerList').addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) Cart.change(b.dataset.id, +b.dataset.d) });
  updateBadge();
}
function drawDrawer() {
  const l = $('#drawerList'); if (!l) return; const c = Cart.items();
  l.innerHTML = c.length ? c.map(i => {
    const p = find(i.id);
    return `<div class="cart-row"><img src="${esc(p.img)}" alt="${esc(p.name)}">
    <div class="flex-grow-1"><b>${esc(p.name)}</b><div class="small">${baht(p.price)}</div></div>
    <div class="qty d-flex align-items-center gap-2"><button class="btn btn-wine" data-id="${p.id}" data-d="-1" aria-label="ลด">−</button>
    <span>${i.qty}</span><button class="btn btn-wine" data-id="${p.id}" data-d="1" aria-label="เพิ่ม">+</button></div></div>`
  }).join('')
    : '<p class="py-5 text-center">ตะกร้ายังว่างอยู่<br><a href="shop.html">เลือกสินค้าในร้านค้า</a></p>';
  $('#drawerTotal').textContent = baht(Cart.total());
}
const toast = m => { $('#toastMsg').textContent = m; bootstrap.Toast.getOrCreateInstance($('#toast'), { delay: 2200 }).show() };

/* ---- 4) เอฟเฟกต์ตอนเลื่อน ---- */
function initScroll() {
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) } }), { threshold: .15 });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));
  // นับตัวเลขสถิติเมื่อเห็นบนจอ
  const co = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; co.unobserve(e.target);
    const el = e.target, end = +el.dataset.count, t0 = performance.now();
    const step = t => { const p = Math.min((t - t0) / 1600, 1); el.textContent = Math.floor(end * (1 - Math.pow(1 - p, 3))).toLocaleString('th-TH') + (el.dataset.suffix || ''); p < 1 && requestAnimationFrame(step) };
    requestAnimationFrame(step)
  }), { threshold: .6 });
  document.querySelectorAll('[data-count]').forEach(el => co.observe(el));
  // ปุ่มกลับขึ้นบน
  const top = $('#toTop');
  addEventListener('scroll', () => top.classList.toggle('show', scrollY > 500), { passive: true });
  top.onclick = () => scrollTo({ top: 0, behavior: 'smooth' });
  // ปิดเมนูมือถือหลังคลิกลิงก์
  document.querySelectorAll('#menu .nav-link').forEach(a => a.addEventListener('click', () => bootstrap.Collapse.getOrCreateInstance('#menu', { toggle: false }).hide()));
}

/* ---- 5) หน้าร้านค้า: กรองหมวดหมู่ + เพิ่มลงตะกร้า ---- */
function productCard(p) {
  const out = p.qty <= 0, low = p.qty > 0 && p.qty <= 5;   // สินค้าหมด / ใกล้หมด
  return `<div class="col-sm-6 col-lg-4 reveal"><article class="plate product${out ? '' : ' clickable'}" data-id="${esc(p.id)}">
    <img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy">
    <div class="body"><small class="cat-label">${esc(p.type)}</small>
      <h3 class="h5 mt-1">${esc(p.name)}</h3><p class="small flex-grow-1">${esc(p.description)}</p>
      ${low ? `<small class="mb-2" style="color:var(--gold)">เหลือเพียง ${p.qty} ชิ้น</small>` : ''}
      <div class="d-flex justify-content-between align-items-center"><span class="price">${baht(p.price)}</span>
      <button class="btn btn-wine add" data-id="${esc(p.id)}" ${out ? 'disabled' : ''}>${out ? 'สินค้าหมด' : 'ใส่ตะกร้า'}</button></div></div></article></div>`;
}
let detailId = null;
function openDetail(id) {   // หน้าต่างรายละเอียดสินค้า (แบบเก่า: รูป หมวด ชื่อ ราคา คำอธิบาย แชร์ เพิ่มลงตะกร้า)
  const p = find(id); if (!p) return; detailId = p.id;
  $('#dImg').src = p.img; $('#dType').textContent = p.type; $('#dName').textContent = p.name;
  $('#dPrice').textContent = baht(p.price); $('#dDesc').textContent = p.description;
  bootstrap.Modal.getOrCreateInstance('#detailModal').show();
}
function shareProduct() {
  const p = find(detailId); if (!p) return;
  const d = { title: p.name, text: `${p.name} - ${baht(p.price)}`, url: location.href };
  if (navigator.share) navigator.share(d).catch(() => { });
  else if (navigator.clipboard) navigator.clipboard.writeText(`${d.text}\n${d.url}`).then(() => toast('คัดลอกลิงก์สินค้าแล้ว'), () => toast('ไม่สามารถคัดลอกลิงก์ได้'));
  else toast('เบราว์เซอร์นี้ไม่รองรับการแชร์');
}
function addFromDetail() {
  if (!Cart.add(detailId)) return;
  bootstrap.Modal.getInstance('#detailModal').hide();
  setTimeout(() => bootstrap.Offcanvas.getOrCreateInstance('#cartDrawer').show(), 350);
}
function initShop() {
  const grid = $('#grid'); if (!grid) return;
  if (LOAD_FAILED || !PRODUCTS.length) {   // โหลดไม่สำเร็จ หรือชีตว่าง
    $('#chips').innerHTML = '';
    grid.innerHTML = `<div class="plate p-4 text-center mx-auto" style="max-width:520px"><p class="mb-3">${LOAD_FAILED ? 'ไม่สามารถโหลดรายการสินค้าได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง' : 'ยังไม่มีรายการสินค้า'}</p><button class="btn btn-brass" onclick="location.reload()">ลองใหม่</button></div>`;
    return;
  }
  const types = [...new Set(PRODUCTS.map(p => p.type))];
  $('#chips').innerHTML = ['ทั้งหมด', ...types].map((t, i) => `<button class="chip${i ? '' : ' active'}" data-cat="${i ? esc(t) : 'all'}">${esc(t)}</button>`).join('');
  const draw = cat => {
    const list = PRODUCTS.filter(p => cat === 'all' || p.type === cat);
    grid.innerHTML = list.length ? list.map(productCard).join('') : '<p class="text-center">ยังไม่มีสินค้าในหมวดนี้</p>';
    grid.querySelectorAll('.reveal').forEach(el => requestAnimationFrame(() => el.classList.add('in')));
  };
  $('#chips').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    document.querySelectorAll('.chip').forEach(x => x.classList.remove('active')); c.classList.add('active'); draw(c.dataset.cat)
  });
  grid.addEventListener('click', e => {
    const b = e.target.closest('.add');
    if (b) { if (Cart.add(b.dataset.id)) bootstrap.Offcanvas.getOrCreateInstance('#cartDrawer').show(); return }
    const card = e.target.closest('.product.clickable'); if (card) openDetail(card.dataset.id);
  });
  draw('all');
}

/* ---- 6) ตรรกะหน้าชำระเงินอยู่ใน js/checkout.js ---- */

/* ---- 7) จดหมายข่าว (หน้าแรก) ---- */
function initNewsletter() {
  const f = $('#newsForm'); if (!f) return;
  f.addEventListener('submit', e => {
    e.preventDefault();
    if (!f.checkValidity()) { f.classList.add('was-validated'); return }
    toast('สมัครรับจดหมายข่าวเรียบร้อยแล้ว ขอบคุณครับ'); f.reset(); f.classList.remove('was-validated')
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  renderChrome(); initScroll(); initNewsletter();
  await loadProducts();            // ดึงสินค้าจาก Google Sheet
  updateBadge(); initShop(); window.initCheckoutPage && initCheckoutPage();
});
