/* =====================================================
   checkout.js — ขั้นตอนสั่งซื้อ
   ขนส่ง → ปักหมุด (เฉพาะ Delivery) → ข้อมูลผู้รับ → ชำระเงิน (+แนบสลิป) → ยืนยัน → LINE + Google Sheet → ใบเสร็จ PDF
   ต้องโหลดหลัง main.js (ใช้ Cart, find, esc, toast ร่วมกัน)
   ===================================================== */
const CK = {
  provinceApi:'https://script.google.com/macros/s/AKfycbwHU1aqw9TATKgHVNcTFSBomSWAdzortx8dgaKAdjfQstl30yb34jtziUk-XTjcHi134g/exec',
  lineApi:'https://line-api-backend.onrender.com/push',
  sheetApi:'https://sheet-backend-lsg9.onrender.com/save-order',
  qrApi:'https://kbank-api-proxy.vercel.app/generate-qr',
  promptPayId:'0654982592'   // เบอร์/เลขบัตร/e-Wallet ของร้าน ใช้สร้าง QR สำรองในเครื่อง
};
const ADMIN_LINE_URL = 'https://lin.ee/8hjkaqt';   // ลิงก์ LINE Admin
const $i = id => document.getElementById(id);
const money = n => Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
let step = 1, receiptUrl = null;

/* ---- ตะกร้า -> รูปแบบเดียวกับระบบเก่า {index,id,name,price,img,count} ---- */
/* ---- ตั้งค่า Delivery (เฉพาะกรุงเทพฯ และปริมณฑล) — ปรับตัวเลขได้ที่นี่ ---- */
const SHIP = {
  address:'ลุมพินี พาร์ค รัตนาธิเบศร์-งามวงศ์วาน ต.บางกระสอ อ.เมืองนนทบุรี จ.นนทบุรี 11000',   // ที่อยู่ร้าน/จุดรับสินค้า
  tileUrl:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',   // แหล่งภาพแผนที่ (เปลี่ยนเป็นผู้ให้บริการอื่นได้ เช่น MapTiler/Stadia ที่มี key)
  tileAttr:'© OpenStreetMap contributors',
  autoGeocode:false,                  // false = ใช้พิกัดตายตัวด้านล่าง (แม่นที่สุด ไม่พึ่งบริการภายนอก) / true = ค้นจากที่อยู่อัตโนมัติ
  geoQueries:['ลุมพินี พาร์ค รัตนาธิเบศร์-งามวงศ์วาน นนทบุรี','Lumpini Park Rattanathibet Ngamwongwan Nonthaburi'],
  origin:{lat:13.863849244862134,lng:100.50279656765136},  // พิกัดจุดต้นทาง (ลุมพินี พาร์ค รัตนาธิเบศร์-งามวงศ์วาน)
  baseFee:36,                         // ค่าบริการเริ่มต้น
  rate1EndKm:20, rate1:7.3,            // กม. 1–20
  rate2EndKm:30, rate2:8.1,            // กม. 21–30
  rate3:14,                            // กม. 31 เป็นต้นไป
  maxKm:40,                           // เกิน 40 กม. ไม่รับ Delivery
  roadFactor:1.3,                     // ระยะเส้นตรง × 1.3 ≈ ระยะถนน
  freeOver:0                          // >0 = ส่งฟรีเมื่อยอดสินค้าครบเท่านี้ (0 = ปิด)
};
const METRO=['กรุงเทพ','นนทบุรี','ปทุมธานี','สมุทรปราการ','นครปฐม','สมุทรสาคร'];
const isMetro=p=>METRO.some(m=>(p||'').includes(m));
let ship={type:'flash',lat:null,lng:null,km:0,fee:0}, map=null, marker=null, originMk=null;
const getCart = () => Cart.items().map((i,k)=>{const p=find(i.id);return {index:k,id:p.id,name:p.name,price:p.price,img:p.img,count:i.qty}});
const subTotal = () => getCart().reduce((s,i)=>s+i.price*i.count,0);
const shipFee = () => (ship.type==='delivery'&&ship.lat!=null&&ship.fee!=null)?ship.fee:0;
const cartTotal = () => subTotal()+shipFee();     // ยอดชำระ = สินค้า + ค่าส่ง (ใช้กับ QR, LINE, ใบเสร็จ)
const mapUrl = () => (ship.type==='delivery'&&ship.lat!=null)?`https://maps.google.com/?q=${ship.lat},${ship.lng}`:'';
const showLoading = () => $i('waiting').style.display='flex';
const hideLoading = () => $i('waiting').style.display='none';

/* ---- SweetAlert2: โหลดเองจาก CDN ไม่ต้องแก้ checkout.html (โหลดล่วงหน้าเพื่อให้ป๊อปอัปขึ้นทันที) ---- */
function loadSwal(){
  if(window.Swal) return Promise.resolve(true);
  return new Promise(res=>{
    const s=document.createElement('script'); s.src='https://cdn.jsdelivr.net/npm/sweetalert2@11';
    s.onload=()=>res(true); s.onerror=()=>res(false); document.head.appendChild(s);
  });
}
// ส่ง LINE ไม่สำเร็จ -> ป๊อปอัปจริงจัง กด "ตกลง" แล้วปิดป๊อปอัปและพาไปที่ LINE Admin
async function lineFailedPopup(){
  hideLoading();
  if(await loadSwal()){
    await Swal.fire({icon:'error',title:'การยืนยันออเดอร์ขัดข้อง',text:'กรุณาติดต่อ Admin',confirmButtonText:'ตกลง',confirmButtonColor:'#FF5A1F',allowOutsideClick:false,allowEscapeKey:false});
  }else{
    alert('การยืนยันออเดอร์ขัดข้อง กรุณาติดต่อ Admin');   // โหลด SweetAlert2 ไม่ได้ -> ใช้ alert แทน
  }
  window.location.href=ADMIN_LINE_URL;
}

/* ---- หาพิกัดร้านจากที่อยู่อัตโนมัติ (Nominatim/OpenStreetMap) — เก็บผลใน localStorage จึงค้นแค่ครั้งแรก ---- */
function applyOrigin(lat,lng){
  SHIP.origin={lat,lng};
  if(originMk) originMk.setLatLng([lat,lng]);
  if(map&&!marker) map.setView([lat,lng],12);
  if(ship.lat!=null) calcDelivery();     // มีหมุดอยู่แล้ว -> คำนวณค่าส่งใหม่จากจุดเริ่มต้นที่ถูกต้อง
}
async function resolveOrigin(){
  if(!SHIP.autoGeocode) return;
  const KEY='menz_origin_v1';
  try{const c=JSON.parse(localStorage.getItem(KEY)); if(c&&c.addr===SHIP.address){applyOrigin(c.lat,c.lng);return}}catch{}
  for(const q of SHIP.geoQueries){
    try{
      const r=await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=th&q='+encodeURIComponent(q));
      const d=await r.json();
      if(d&&d[0]){
        const lat=+d[0].lat, lng=+d[0].lon;
        // รับเฉพาะผลที่อยู่ในพื้นที่นนทบุรี กันได้สถานที่ชื่อซ้ำที่อื่น
        if(lat>13.78&&lat<13.95&&lng>100.42&&lng<100.62){
          applyOrigin(lat,lng);
          try{localStorage.setItem(KEY,JSON.stringify({addr:SHIP.address,lat,lng}))}catch{}
          return;
        }
      }
    }catch(e){console.warn('ค้นพิกัดร้านไม่สำเร็จ:',e)}
    await new Promise(r=>setTimeout(r,1100));   // Nominatim จำกัด 1 คำขอ/วินาที
  }
  console.warn('หาพิกัดร้านอัตโนมัติไม่ได้ ใช้พิกัดสำรองใน SHIP.origin');
}
function haversine(a,b,c,d){const R=6371,t=x=>x*Math.PI/180,dl=t(c-a),dg=t(d-b);
  const k=Math.sin(dl/2)**2+Math.cos(t(a))*Math.cos(t(c))*Math.sin(dg/2)**2;return 2*R*Math.asin(Math.sqrt(k))}
function calcDelivery(){
  ship.km=Math.round(haversine(SHIP.origin.lat,SHIP.origin.lng,ship.lat,ship.lng)*SHIP.roadFactor*10)/10;
  if(ship.km>SHIP.maxKm) ship.fee=null;
  else if(SHIP.freeOver&&subTotal()>=SHIP.freeOver) ship.fee=0;
  else{
    const km=Math.ceil(ship.km); // คิดเป็นกม.เต็ม ปัดเศษขึ้น
    const km1=Math.min(km,SHIP.rate1EndKm);
    const km2=Math.min(Math.max(km-SHIP.rate1EndKm,0),SHIP.rate2EndKm-SHIP.rate1EndKm);
    const km3=Math.max(km-SHIP.rate2EndKm,0);
    const distanceFee=km1*SHIP.rate1+km2*SHIP.rate2+km3*SHIP.rate3;
    ship.fee=Math.round((SHIP.baseFee+distanceFee)*100)/100;
  }
  $i('distInfo').textContent=ship.fee==null
    ?`ระยะประมาณ ${ship.km} กม. — เกินพื้นที่ให้บริการ Delivery (ไม่เกิน ${SHIP.maxKm} กม.) กรุณาเลือกจุดใหม่หรือใช้ Flash Express`
    :`ระยะประมาณ ${ship.km} กม. — ค่าส่ง ${money(ship.fee)} บาท`;
  renderSummary();
}
function initMap(){
  if(map) return;
  map=L.map('map').setView([SHIP.origin.lat,SHIP.origin.lng],11);
  const tl=L.tileLayer(SHIP.tileUrl,{maxZoom:19,attribution:SHIP.tileAttr}).addTo(map);
  let bad=0; tl.on('tileerror',()=>{ if(++bad===4) toast('โหลดภาพแผนที่ไม่สำเร็จ — กรุณาเปิดเว็บผ่านเว็บเซิร์ฟเวอร์หรือโดเมนจริง ไม่ใช่เปิดไฟล์ในเครื่อง') });
  originMk=L.circleMarker([SHIP.origin.lat,SHIP.origin.lng],{radius:8,color:'#8B1E2D',fillColor:'#FF5A1F',fillOpacity:1}).addTo(map).bindTooltip('MENZSHOPS (จุดรับสินค้า)');
  map.on('click',e=>setPin(e.latlng.lat,e.latlng.lng));
}
function setPin(lat,lng){
  if(!marker){marker=L.marker([lat,lng],{draggable:true}).addTo(map);marker.on('dragend',()=>{const q=marker.getLatLng();setPin(q.lat,q.lng)})}
  else marker.setLatLng([lat,lng]);
  ship.lat=lat;ship.lng=lng;calcDelivery();reverseAddr();
}
function useMyLocation(){
  if(!navigator.geolocation){toast('อุปกรณ์นี้ไม่รองรับการระบุตำแหน่ง');return}
  navigator.geolocation.getCurrentPosition(
    pos=>{map.setView([pos.coords.latitude,pos.coords.longitude],16);setPin(pos.coords.latitude,pos.coords.longitude)},
    ()=>toast('อ่านตำแหน่งไม่ได้ กรุณาอนุญาตการเข้าถึงตำแหน่ง หรือแตะบนแผนที่เพื่อปักหมุด'),
    {enableHighAccuracy:true,timeout:10000});
}
/* ---- ค้นหาสถานที่ (แบบแอป delivery): พิมพ์ -> รายการแนะนำ -> เลือกแล้วปักหมุด ----
   ใช้ Photon (komoot) ที่รองรับการพิมพ์ค้นหาทันที จำกัดพื้นที่กรุงเทพฯ/ปริมณฑล ถ้าไม่พบใช้ Nominatim สำรองเมื่อกด Enter */
let placeItems=[], searchSeq=0, searchTimer=null, revTimer=null;
async function photonSearch(q){
  const r=await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${SHIP.origin.lat}&lon=${SHIP.origin.lng}&bbox=99.95,13.4,101.1,14.4`);
  const d=await r.json();
  return (d.features||[]).map(f=>{
    const p=f.properties||{}, [lng,lat]=f.geometry.coordinates;
    const title=p.name||[p.housenumber,p.street].filter(Boolean).join(' ')||p.district||p.city||'';
    const sub=[p.name&&p.street?p.street:'',p.district||p.locality,p.city,p.state].filter(Boolean).join(' · ');
    return {title,sub,lat,lng};
  }).filter(x=>x.title);
}
async function nominatimSearch(q){
  const r=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=th&accept-language=th&viewbox=99.95,14.4,101.1,13.4&bounded=1&q=${encodeURIComponent(q)}`);
  return (await r.json()).map(x=>{const [t,...rest]=x.display_name.split(', ');return {title:t,sub:rest.slice(0,3).join(' · '),lat:+x.lat,lng:+x.lon}});
}
async function searchPlaces(q,deep){
  const seq=++searchSeq; let items=[];
  try{items=await photonSearch(q)}catch(e){console.warn('Photon ใช้ไม่ได้:',e)}
  if(!items.length&&deep){try{items=await nominatimSearch(q)}catch(e){console.warn('Nominatim ใช้ไม่ได้:',e)}}
  if(seq!==searchSeq) return;               // ผลเก่าที่ตอบช้ากว่าคำใหม่ -> ทิ้ง
  placeItems=items;
  const box=$i('placeList');
  box.innerHTML=items.length
    ?items.map((it,i)=>`<div class="place-item" role="option" data-i="${i}">${esc(it.title)}<small>${esc(it.sub)}</small></div>`).join('')
    :'<div class="place-empty">ไม่พบสถานที่ ลองพิมพ์คำอื่น หรือแตะบนแผนที่เพื่อปักหมุดเอง</div>';
  box.classList.remove('d-none');
}
function choosePlace(it){
  $i('placeSearch').value=it.title; $i('placeList').classList.add('d-none');
  initMap(); map.setView([it.lat,it.lng],17); setPin(it.lat,it.lng);
}
function reverseAddr(){   // ที่อยู่โดยประมาณของหมุด (แสดงให้ลูกค้าตรวจ และแนบไปกับออเดอร์)
  clearTimeout(revTimer); ship.addr=''; $i('pinAddr').textContent='';
  revTimer=setTimeout(async()=>{
    try{
      const r=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=th&lat=${ship.lat}&lon=${ship.lng}`);
      const d=await r.json();
      if(d&&d.display_name){ship.addr=d.display_name;$i('pinAddr').textContent='📍 '+d.display_name}
    }catch(e){}
  },800);
}
function initPlaceSearch(){
  const inp=$i('placeSearch'), box=$i('placeList');
  inp.addEventListener('input',()=>{
    clearTimeout(searchTimer); const q=inp.value.trim();
    if(q.length<2){box.classList.add('d-none');return}
    searchTimer=setTimeout(()=>searchPlaces(q,false),400);   // รอผู้ใช้หยุดพิมพ์ ลดจำนวนคำขอ
  });
  inp.addEventListener('keydown',e=>{
    if(e.key==='Enter'){e.preventDefault();const q=inp.value.trim();if(q.length>=2){clearTimeout(searchTimer);searchPlaces(q,true)}}
    if(e.key==='Escape') box.classList.add('d-none');
  });
  box.addEventListener('click',e=>{const it=e.target.closest('.place-item');if(it)choosePlace(placeItems[+it.dataset.i])});
  document.addEventListener('click',e=>{if(!e.target.closest('#placeSearch,#placeList'))box.classList.add('d-none')});
}
function onShipChange(){
  const selected=document.querySelector('input[name=ship]:checked');
  if(!selected) return;
  ship.type=selected.value;
  $i('mapBox').classList.toggle('d-none',ship.type!=='delivery');
  if(ship.type==='delivery'&&step===2){initMap();setTimeout(()=>map.invalidateSize(),150)}
  renderSummary();
}
function updateShipOptions(){   // Delivery เลือกได้เฉพาะจังหวัดในกรุงเทพฯ/ปริมณฑล
  const province=$i('province').value.trim(), outsideRegion=!!province&&!isMetro(province);
  const d=document.querySelector('input[name=ship][value=delivery]');
  d.disabled=outsideRegion; $i('deliveryOpt').classList.toggle('disabled',outsideRegion);
  $i('deliveryNote').textContent=outsideRegion
    ?'Delivery ใช้ได้เฉพาะกรุงเทพฯ และปริมณฑล (จังหวัดที่เลือกอยู่นอกพื้นที่)'
    :province?'':'ยืนยันพื้นที่ Delivery หลังกรอกจังหวัดในข้อมูลผู้รับ';
  if(outsideRegion&&ship.type==='delivery'){
    document.querySelector('input[name=ship][value=flash]').checked=true;
    onShipChange();
    toast('จังหวัดนี้อยู่นอกพื้นที่ Delivery ระบบเปลี่ยนเป็น Flash Express');
  }
}
function validateShip(){
  if(ship.type!=='delivery') return true;
  if(ship.lat==null){toast('กรุณาปักหมุดจุดจัดส่งบนแผนที่');return false}
  if(ship.fee==null){toast('จุดจัดส่งอยู่นอกพื้นที่ Delivery กรุณาเลือกจุดใหม่หรือใช้ Flash Express');return false}
  return true;
}
function lockComplete(){   // ยอดอาจเปลี่ยนเมื่อย้อนกลับมาแก้ขนส่ง -> ต้องแนบสลิปใหม่
  const b=$i('completebtn'); b.disabled=true; b.textContent='ยืนยันคำสั่งซื้อ (แนบสลิปก่อน)'; $i('slip').value='';
}

function initCheckoutPage(){
  resolveOrigin();
  $i('feeRule').textContent=`เริ่มต้น ${SHIP.baseFee} บาท · กม. 1–${SHIP.rate1EndKm}: ${SHIP.rate1.toFixed(1)} บาท/กม. · กม. ${SHIP.rate1EndKm+1}–${SHIP.rate2EndKm}: ${SHIP.rate2.toFixed(1)} บาท/กม. · กม. ${SHIP.rate2EndKm+1}+: ${SHIP.rate3} บาท/กม. (ปัดขึ้นเป็นกม.เต็ม)`+(SHIP.freeOver?` · ซื้อครบ ${SHIP.freeOver} บาท ส่งฟรี`:'');
  document.querySelectorAll('input[name=ship]').forEach(r=>r.addEventListener('change',onShipChange));
  $i('shiptype').addEventListener('click',()=>{
    if(!getCart().length){toast('ไม่มีสินค้าในตะกร้า');return}
    onShipChange();
    showStep(ship.type==='delivery'?2:3);
  });
  $i('province').addEventListener('change',updateShipOptions);
  initPlaceSearch();
  loadSwal();
  if(location.protocol==='file:'){   // เปิดจากไฟล์ในเครื่อง origin = null -> เซิร์ฟเวอร์ LINE/Sheet จะบล็อกด้วย CORS
    console.warn('เปิดหน้านี้ผ่าน file:// — API ของ LINE/Google Sheet จะถูกบล็อกด้วย CORS ให้เปิดผ่านเว็บเซิร์ฟเวอร์หรือโดเมนจริง');
    toast('เปิดจากไฟล์ในเครื่อง (file://) ระบบ LINE/Sheet จะถูกบล็อก กรุณาเปิดผ่านเว็บเซิร์ฟเวอร์หรือโดเมนจริง');
  }
  $i('ordernumber').textContent = Math.floor(10000000+Math.random()*90000000);
  loadProvince(); onShipChange(); renderSummary(); showStep(1);
  addEventListener('cartchange', renderSummary);   // แก้จำนวนในลิ้นชักแล้วสรุปรายการอัปเดตตาม
  document.addEventListener('click',e=>{
    const back=e.target.closest('[data-back-flow]');
    if(back){e.preventDefault();showStep(ship.type==='delivery'?2:1);return}
    const b=e.target.closest('[data-go]'); if(!b) return;
    e.preventDefault();
    const to=+b.dataset.go;
    if(to===3&&step===2&&!validateShip())return;
    if(to===4&&step===3){
      if(!getCart().length){toast('ไม่มีสินค้าในตะกร้า');return}
      if(!validateForm())return;
      if(!validateShip()){showStep(2);return}
    }
    showStep(to);
  });
  document.querySelectorAll('#firstName,#lastName,#email,#address,#zipcode,#tel,#province').forEach(el=>el.addEventListener('input',()=>el.classList.remove('is-invalid')));
  $i('receiptModal').addEventListener('hidden.bs.modal',()=>{   // ปิดใบเสร็จ -> ล้างตะกร้า กลับหน้าแรก
    Cart.clear(); resetForm(); if(receiptUrl){URL.revokeObjectURL(receiptUrl);receiptUrl=null}
    location.replace('index.html');
  });
}
async function loadProvince(){
  const sel=$i('province');
  try{
    const list=await (await fetch(CK.provinceApi)).json();
    sel.innerHTML='<option value="" selected disabled>เลือกจังหวัด</option>'+list.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
  }catch(err){console.error(err);sel.innerHTML='<option value="">โหลดข้อมูลไม่สำเร็จ</option>'}
}
function renderSummary(){
  const items=getCart();
  $i('summaryCart').innerHTML=items.length?items.map(i=>`<li class="d-flex justify-content-between py-2 border-bottom" style="border-color:#4a403b!important"><div><div>${esc(i.name)}</div><small>${money(i.price)} × ${i.count}</small></div><b>${money(i.price*i.count)}</b></li>`).join(''):'<li class="text-center py-3">ไม่มีสินค้าในตะกร้า</li>';
  $i('shipFee').textContent=ship.type==='delivery'?(ship.lat==null?'รอปักหมุด':ship.fee==null?'นอกพื้นที่':money(ship.fee)):'ฟรี';
  $i('amount').textContent=money(cartTotal());
}
function resetShip(){
  ship={type:'flash',lat:null,lng:null,km:0,fee:0};
  document.querySelector('input[name=ship][value=flash]').checked=true;
  if(marker){marker.remove();marker=null}
  $i('distInfo').textContent=''; $i('pinAddr').textContent=''; $i('placeSearch').value=''; $i('placeList').classList.add('d-none'); onShipChange();
}
function resetForm(){
  resetShip();
  ['firstName','lastName','address','zipcode','tel','email'].forEach(id=>{$i(id).value=''});
  $i('province').selectedIndex=0; $i('slip').value='';
  document.querySelectorAll('input[name=pay]').forEach(r=>r.checked=false);
  document.querySelectorAll('.is-invalid').forEach(e=>e.classList.remove('is-invalid'));
  const b=$i('completebtn'); b.disabled=true; b.textContent='ยืนยันคำสั่งซื้อ (แนบสลิปก่อน)';
  $i('ordernumber').textContent=Math.floor(10000000+Math.random()*90000000);
  showStep(1);
}
function showStep(n){
  if(n===2&&ship.type!=='delivery') n=3;
  if(n===2){onShipChange();initMap();setTimeout(()=>map.invalidateSize(),150)}
  if(n<4) lockComplete();
  step=n;
  document.querySelectorAll('[data-step]').forEach(s=>s.classList.toggle('d-none',+s.dataset.step!==n));
  const stage=n===1?1:n===4?3:2;
  document.querySelectorAll('[data-pill]').forEach(p=>p.classList.toggle('on',+p.dataset.pill<=stage));
  scrollTo({top:0,behavior:'smooth'});
}
function validateForm(){   // บังคับกรอกทุกช่อง + ตรวจรูปแบบ
  const rules={firstName:v=>v,lastName:v=>v,email:v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),address:v=>v,province:v=>v,zipcode:v=>/^\d{5}$/.test(v),tel:v=>/^\d{9,10}$/.test(v)};
  let first=null;
  for(const [id,ok] of Object.entries(rules)){
    const el=$i(id), good=!!ok((el.value||'').trim());
    el.classList.toggle('is-invalid',!good); if(!good&&!first) first=el;
  }
  if(first){toast('กรุณากรอกข้อมูลให้ถูกต้องและครบทุกช่อง');first.focus();return false}
  return true;
}

/* ---- ชำระเงิน ---- */
const selectedPay = () => document.querySelector('input[name=pay]:checked')?.value || '';
function openChoice(){
  const pay=selectedPay(); if(!pay){toast('กรุณาเลือกช่องทางการชำระเงิน');return}
  ['qr','transfer','credit','truemoney'].forEach(k=>$i('pane-'+k).classList.toggle('d-none',k!==pay));
  $i('total1').textContent=money(cartTotal());
  bootstrap.Modal.getOrCreateInstance('#payModal').show();
  if(pay==='qr') openQrcode();
}
function confirmSlip(){   // ต้องแนบสลิปก่อน จึงปลดล็อกปุ่มยืนยันคำสั่งซื้อ
  if(!$i('slip').files.length){toast('กรุณาแนบสลิปการชำระเงินก่อน');return}
  bootstrap.Modal.getInstance('#payModal').hide();
  const b=$i('completebtn'); b.disabled=false; b.textContent='ยืนยันคำสั่งซื้อ';
}
/* PromptPay (EMVCo/BOT): เรียก API ก่อน ถ้าไม่ได้ใช้ตัวสร้างสำรองในเครื่อง */
const ppField=(id,v)=>id+('00'+v.length).slice(-2)+v;
function ppCrc16(d){let c=0xFFFF;for(let i=0;i<d.length;i++){c^=d.charCodeAt(i)<<8;for(let j=0;j<8;j++){c=(c&0x8000)?((c<<1)^0x1021):(c<<1);c&=0xFFFF}}return ('0000'+c.toString(16).toUpperCase()).slice(-4)}
function ppPayload(target,amount){
  const n=(target||'').replace(/\D/g,'');
  const type=n.length>=15?'03':n.length>=13?'02':'01';
  const tgt=n.length>=13?n:('0000000000000'+n.replace(/^0/,'66')).slice(-13);
  let p=ppField('00','01')+ppField('01',amount?'12':'11')+ppField('29',ppField('00','A000000677010111')+ppField(type,tgt))+ppField('58','TH')+ppField('53','764');
  if(amount)p+=ppField('54',Number(amount).toFixed(2));
  p+='6304';return p+ppCrc16(p);
}
async function localQr(text){
  if(window.QRCodeLocal){   // วาดลง canvas แบบเดียวกับ renderQRtoDataURL ของระบบเก่า
    const qr=QRCodeLocal.make(text,'M'), margin=4, total=qr.size+margin*2, scale=Math.max(1,Math.floor(300/total));
    const cv=document.createElement('canvas'); cv.width=cv.height=scale*total;
    const ctx=cv.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height); ctx.fillStyle='#000';
    for(let r=0;r<qr.size;r++)for(let c=0;c<qr.size;c++)if(qr.modules[r][c])ctx.fillRect((c+margin)*scale,(r+margin)*scale,scale,scale);
    return cv.toDataURL('image/png');
  }
  return QRCode.toDataURL(text,{width:300,margin:4,errorCorrectionLevel:'M'});
}
async function openQrcode(){
  const amount=cartTotal(), img=$i('qrImage'); if(!amount){toast('ไม่มีสินค้าในตะกร้า');return}
  img.removeAttribute('src');
  try{
    const r=await fetch(CK.qrApi,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amount})});
    const d=await r.json(); if(d&&d.RespCode===200&&d.result){img.src=d.result;return}
    throw new Error(d&&d.RespMessage||'API error');
  }catch(err){
    console.warn('QR API ใช้ไม่ได้ ใช้ตัวสำรองในเครื่องแทน:',err);
    try{img.src=await localQr(ppPayload(CK.promptPayId,amount))}
    catch(e){console.error(e);toast('สร้าง QR ไม่สำเร็จ')}
  }
}

/* ---- ยืนยันคำสั่งซื้อ: LINE (จำเป็น) -> Google Sheet -> ใบเสร็จ ---- */
const customerData=()=>({orderNumber:$i('ordernumber').textContent,name:$i('firstName').value,lastname:$i('lastName').value,address:$i('address').value,province:$i('province').value,zipcode:$i('zipcode').value,tel:$i('tel').value,email:$i('email').value,detail:ship.type,shipping:ship.type==='delivery'?'Delivery':'Flash Express',shippingFee:shipFee(),distanceKm:ship.type==='delivery'?ship.km:'',lat:ship.lat??'',lng:ship.lng??'',mapUrl:mapUrl(),pinAddress:ship.addr||'',total:cartTotal(),cart:getCart()});
async function postJson(url,body){
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok) throw new Error(url+' '+r.status);
}
/* ---- เตรียมรูปสลิปส่งไป LINE ----
   อ่านไฟล์ที่ลูกค้าแนบ -> ย่อและแปลงเป็น JPEG ให้ตรงกับที่ backend รับ
   (JPEG/PNG เท่านั้น, ต้นฉบับ ≤ 10MB, ภาพตัวอย่าง ≤ 1MB) ไฟล์ HEIC/WebP/ภาพใหญ่ก็ส่งได้ */
async function loadImageSource(file){
  if(window.createImageBitmap){ try{ return await createImageBitmap(file); }catch(e){} }
  return await new Promise((res,rej)=>{
    const u=URL.createObjectURL(file), im=new Image();
    im.onload=()=>{URL.revokeObjectURL(u);res(im)};
    im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('อ่านไฟล์รูปไม่ได้'))};
    im.src=u;
  });
}
function toJpegDataUrl(src,maxSide,quality){
  const w=src.width||src.naturalWidth, h=src.height||src.naturalHeight, k=Math.min(1,maxSide/Math.max(w,h));
  const cv=document.createElement('canvas'); cv.width=Math.max(1,Math.round(w*k)); cv.height=Math.max(1,Math.round(h*k));
  const ctx=cv.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,cv.width,cv.height);   // พื้นขาว กัน PNG โปร่งใสกลายเป็นดำ
  ctx.drawImage(src,0,0,cv.width,cv.height);
  return cv.toDataURL('image/jpeg',quality);
}
async function buildSlipPayload(){
  const f=$i('slip').files[0]; if(!f) return null;
  const src=await loadImageSource(f);
  const payload={originalDataUrl:toJpegDataUrl(src,1600,.85), previewDataUrl:toJpegDataUrl(src,400,.7)};
  if(src.close) src.close();
  return payload;
}
async function sendLineMessage(){
  const d=customerData();
  let m=`📦 ออเดอร์ใหม่\n\nเลขคำสั่งซื้อ : ${d.orderNumber}\nผู้รับ : ${d.name} ${d.lastname}\nโทร : ${d.tel}\nอีเมล : ${d.email}\nที่อยู่ : ${d.address} ${d.province} ${d.zipcode}\n\nรายการสินค้า\n`;
  d.cart.forEach((it,i)=>{m+=`${i+1}. ${it.name} x ${it.count}\n`});
  m+=`\nขนส่ง : ${d.shipping}`+(ship.type==='delivery'?` (${ship.km} กม.) ค่าส่ง ${money(shipFee())} บาท\n📍 ${d.mapUrl}`+(ship.addr?`\nที่อยู่หมุด : ${ship.addr}`:''):' (ฟรี)');
  m+=`\n\nยอดรวม : ${money(cartTotal())} บาท`;
  let slip=null;   // แนบสลิปไปกับข้อความ LINE (เดิมส่งแค่ {message} จึงไม่มีรูปไปถึง LINE)
  try{ slip=await buildSlipPayload(); }catch(e){ console.error('เตรียมรูปสลิปไม่สำเร็จ:',e); }
  if(!slip) m+='\n\n⚠️ แนบสลิปไม่สำเร็จ (อ่านไฟล์รูปไม่ได้) กรุณาตรวจสลิปกับลูกค้า';
  await postJson(CK.lineApi, slip?{message:m,slip}:{message:m});
}
async function sendAll(event){
  event?.preventDefault();
  if(!getCart().length){toast('ไม่มีสินค้าในตะกร้า');return}
  if(!validateForm()){showStep(3);validateForm();return}
  if(!validateShip()){showStep(2);return}
  if(!selectedPay()){toast('กรุณาเลือกช่องทางชำระเงิน');return}
  showLoading();
  try{
    try{await sendLineMessage()}catch(e){console.error('ส่ง LINE ไม่สำเร็จ ออเดอร์ยังไม่ได้บันทึก:',e);await lineFailedPopup();return}
    await postJson(CK.sheetApi,customerData());
    $i('completebtn').disabled=true;
    try{await printLabel()}
    catch(e){console.error(e);$i('receiptStatus').textContent='บันทึกคำสั่งซื้อแล้ว แต่สร้าง PDF ไม่สำเร็จ คุณยังพิมพ์ใบเสร็จได้';bootstrap.Modal.getOrCreateInstance('#receiptModal').show()}
  }catch(e){console.error(e);alert('เกิดข้อผิดพลาด กรุณาลองใหม่')}
  finally{hideLoading()}
}

/* ---- ใบเสร็จ ---- */
function thaiNum(n){
  const v=Math.floor(Math.max(0,Number(n)||0)), dg=['ศูนย์','หนึ่ง','สอง','สาม','สี่','ห้า','หก','เจ็ด','แปด','เก้า'], pl=['','สิบ','ร้อย','พัน','หมื่น','แสน'];
  if(!v) return 'ศูนย์';
  if(v>=1000000){const r=v%1000000;return thaiNum(Math.floor(v/1000000))+'ล้าน'+(r?thaiNum(r):'')}
  const t=String(v);let o='';
  for(let i=0;i<t.length;i++){const d=+t[i];if(!d)continue;const p=t.length-i-1;
    o+= p===1&&d===1?'สิบ': p===1&&d===2?'ยี่สิบ': p===0&&d===1&&v>1?'เอ็ด': dg[d]+pl[p]}
  return o;
}
function bahtText(a){const s=Math.round((Number(a)||0)*100),b=Math.floor(s/100),st=s%100;return thaiNum(b)+'บาท'+(st?thaiNum(st)+'สตางค์':'ถ้วน')}
function buildReceipt(){
  const d=customerData(), t=cartTotal();
  const date=new Intl.DateTimeFormat('en-US',{month:'2-digit',day:'2-digit',year:'numeric'}).format(new Date());
  $i('headrecieve').innerHTML=`<div class="receipt-heading"><div class="receipt-store"><img src="img/logo.png" class="receipt-logo" alt="MENZSHOPS" data-f="1" onerror="this.style.display='none'"><div><div class="receipt-store-name">MENZSHOPS</div><div>10/1 ต.บางกระสอ อ.เมืองนนทบุรี</div><div>จ.นนทบุรี 11000 โทร 0644522924</div></div></div><div class="receipt-meta"><div>${date}</div><div>เลขคำสั่งซื้อ ${esc(d.orderNumber)}</div></div></div>
  <h1 class="receipt-title">ใบเสร็จรับเงิน</h1>
  <div class="receipt-customer"><div><strong>รับเงินจาก</strong> ${esc(d.name+' '+d.lastname)}</div><div><strong>ที่อยู่</strong> ${esc([d.address,d.province,d.zipcode].filter(Boolean).join(' '))}</div></div>
  <div class="receipt-items-title">รายการสินค้า</div>`;
  $i('bodyrecieve').innerHTML=d.cart.map((it,i)=>`<tr><td class="receipt-index">${i+1}</td><td>${esc(it.name)}</td><td class="receipt-quantity">${it.count}</td><td class="receipt-price">${money(it.price*it.count)}</td></tr>`).join('');
  $i('recieveAmount').textContent=money(subTotal());$i('receiptShip').textContent=money(shipFee());$i('recieveDiscount').textContent='0.00';$i('receiptNetAmount').textContent=money(t);
  $i('recieveBahtText').textContent=bahtText(t);
}
async function generateReceiptPdf(){
  const el=$i('print-area'), no=String($i('ordernumber').textContent).replace(/[^\w-]/g,'');
  if(document.fonts&&document.fonts.ready) await document.fonts.ready;
  const logo=el.querySelector('.receipt-logo'); if(logo&&logo.decode){try{await logo.decode()}catch(e){}}
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  el.classList.add('receipt-pdf-layout');
  let blob;
  try{blob=await html2pdf().set({margin:0,image:{type:'jpeg',quality:.98},html2canvas:{scale:2,useCORS:true,backgroundColor:'#ffffff'},jsPDF:{unit:'mm',format:'a5',orientation:'portrait'},pagebreak:{mode:['css','legacy']}}).from(el).outputPdf('blob')}
  finally{el.classList.remove('receipt-pdf-layout')}
  if(!(blob instanceof Blob)) throw new Error('สร้าง PDF ไม่ได้');
  if(receiptUrl) URL.revokeObjectURL(receiptUrl);
  receiptUrl=URL.createObjectURL(blob);
  const b=$i('downloadReceiptBtn'); b.dataset.filename=`receipt-${no}.pdf`; b.dataset.ready='true';
}
async function downloadReceiptPdf(){
  const b=$i('downloadReceiptBtn');
  try{
    if(!receiptUrl||b.dataset.ready!=='true') await generateReceiptPdf();
    const a=document.createElement('a');a.href=receiptUrl;a.download=b.dataset.filename||'receipt.pdf';document.body.appendChild(a);a.click();a.remove();
  }catch(e){console.error(e);toast('สร้างไฟล์ PDF ไม่สำเร็จ กรุณาลองอีกครั้ง')}
}
async function printLabel(){
  buildReceipt();
  $i('receiptStatus').textContent='กำลังเตรียมใบเสร็จ PDF...';
  const el=$i('receiptModal'), shown=new Promise(r=>el.addEventListener('shown.bs.modal',r,{once:true}));
  bootstrap.Modal.getOrCreateInstance(el).show(); await shown;
  await generateReceiptPdf();
  $i('receiptStatus').textContent='บันทึกคำสั่งซื้อและสร้างใบเสร็จ PDF เรียบร้อยแล้ว';
}