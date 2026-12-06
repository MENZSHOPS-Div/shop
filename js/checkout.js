/* =====================================================
   checkout.js — ขั้นตอนสั่งซื้อ (ฟังก์ชันจากหน้าเก่า)
   ข้อมูลผู้รับ → ขนส่ง → ชำระเงิน (+แนบสลิป) → ยืนยัน → LINE + Google Sheet → ใบเสร็จ PDF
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
const getCart = () => Cart.items().map((i,k)=>{const p=find(i.id);return {index:k,id:p.id,name:p.name,price:p.price,img:p.img,count:i.qty}});
const cartTotal = () => getCart().reduce((s,i)=>s+i.price*i.count,0);
const showLoading = () => $i('waiting').style.display='flex';
const hideLoading = () => $i('waiting').style.display='none';
const MAX_SLIP_BYTES = 10 * 1024 * 1024;
const ALLOWED_SLIP_TYPES = new Set(['image/jpeg','image/png']);

function readFileAsDataUrl(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('อ่านไฟล์สลิปไม่สำเร็จ'));
    reader.readAsDataURL(file);
  });
}
function makeSlipPreview(file){
  return new Promise((resolve,reject)=>{
    const objectUrl=URL.createObjectURL(file), image=new Image();
    const cleanUp=()=>URL.revokeObjectURL(objectUrl);
    image.onload=()=>{
      const edge=600, scale=Math.min(1,edge/Math.max(image.naturalWidth,image.naturalHeight));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const context=canvas.getContext('2d');
      if(!context){cleanUp();reject(new Error('เตรียมภาพตัวอย่างสลิปไม่สำเร็จ'));return}
      context.fillStyle='#fff'; context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,0,0,canvas.width,canvas.height);
      cleanUp();
      try{resolve(canvas.toDataURL('image/jpeg',0.75))}
      catch(error){reject(error)}
    };
    image.onerror=()=>{cleanUp();reject(new Error('เปิดรูปสลิปไม่สำเร็จ'))};
    image.src=objectUrl;
  });
}
async function buildSlipPayload(file){
  if(!file) throw new Error('กรุณาแนบสลิปการชำระเงิน');
  if(!ALLOWED_SLIP_TYPES.has(file.type)) throw new Error('รองรับรูปสลิปเฉพาะไฟล์ JPG หรือ PNG');
  if(file.size>MAX_SLIP_BYTES) throw new Error('รูปสลิปต้องมีขนาดไม่เกิน 10 MB');
  const [originalDataUrl,previewDataUrl]=await Promise.all([
    readFileAsDataUrl(file),
    makeSlipPreview(file),
  ]);
  return {originalDataUrl,previewDataUrl};
}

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

function initCheckoutPage(){
  loadSwal();
  if(location.protocol==='file:'){   // เปิดจากไฟล์ในเครื่อง origin = null -> เซิร์ฟเวอร์ LINE/Sheet จะบล็อกด้วย CORS
    console.warn('เปิดหน้านี้ผ่าน file:// — API ของ LINE/Google Sheet จะถูกบล็อกด้วย CORS ให้เปิดผ่านเว็บเซิร์ฟเวอร์หรือโดเมนจริง');
    toast('เปิดจากไฟล์ในเครื่อง (file://) ระบบ LINE/Sheet จะถูกบล็อก กรุณาเปิดผ่านเว็บเซิร์ฟเวอร์หรือโดเมนจริง');
  }
  $i('ordernumber').textContent = Math.floor(10000000+Math.random()*90000000);
  loadProvince(); renderSummary();
  addEventListener('cartchange', renderSummary);   // แก้จำนวนในลิ้นชักแล้วสรุปรายการอัปเดตตาม
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-go]'); if(!b) return;
    const to=+b.dataset.go;
    if(to>step&&step===1){ if(!getCart().length){toast('ไม่มีสินค้าในตะกร้า');return} if(!validateForm())return; }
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
  $i('amount').textContent=money(cartTotal());
}
function resetForm(){
  ['firstName','lastName','address','zipcode','tel','email'].forEach(id=>{$i(id).value=''});
  $i('province').selectedIndex=0; $i('slip').value='';
  document.querySelectorAll('input[name=pay]').forEach(r=>r.checked=false);
  document.querySelectorAll('.is-invalid').forEach(e=>e.classList.remove('is-invalid'));
  const b=$i('completebtn'); b.disabled=true; b.textContent='ยืนยันคำสั่งซื้อ (แนบสลิปก่อน)';
  $i('ordernumber').textContent=Math.floor(10000000+Math.random()*90000000);
  showStep(1);
}
function showStep(n){
  step=n;
  document.querySelectorAll('[data-step]').forEach(s=>s.classList.toggle('d-none',+s.dataset.step!==n));
  document.querySelectorAll('[data-pill]').forEach(p=>p.classList.toggle('on',+p.dataset.pill<=n));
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
  const file=$i('slip').files[0];
  if(!file){toast('กรุณาแนบสลิปการชำระเงินก่อน');return}
  if(!ALLOWED_SLIP_TYPES.has(file.type)){toast('รองรับรูปสลิปเฉพาะไฟล์ JPG หรือ PNG');return}
  if(file.size>MAX_SLIP_BYTES){toast('รูปสลิปต้องมีขนาดไม่เกิน 10 MB');return}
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
const customerData=()=>({orderNumber:$i('ordernumber').textContent,name:$i('firstName').value,lastname:$i('lastName').value,address:$i('address').value,province:$i('province').value,zipcode:$i('zipcode').value,tel:$i('tel').value,email:$i('email').value,detail:'Email',cart:getCart()});
async function postJson(url,body){
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!r.ok) throw new Error(url+' '+r.status);
}
async function sendLineMessage(){
  const d=customerData();
  const slip=await buildSlipPayload($i('slip').files[0]);
  let m=`📦 ออเดอร์ใหม่\n\nเลขคำสั่งซื้อ : ${d.orderNumber}\nผู้รับ : ${d.name} ${d.lastname}\nโทร : ${d.tel}\nอีเมล : ${d.email}\nที่อยู่ : ${d.address} ${d.province} ${d.zipcode}\n\nรายการสินค้า\n`;
  d.cart.forEach((it,i)=>{m+=`${i+1}. ${it.name} x ${it.count}\n`});
  m+=`\nยอดรวม : ${money(cartTotal())} บาท`;
  await postJson(CK.lineApi,{message:m,slip});
}
async function sendAll(event){
  event?.preventDefault();
  if(!getCart().length){toast('ไม่มีสินค้าในตะกร้า');return}
  if(!validateForm()){showStep(1);return}
  if(!selectedPay()){toast('กรุณาเลือกช่องทางชำระเงิน');return}
  showLoading();
  try{
    try{await sendLineMessage()}catch(e){console.error('ส่ง LINE ไม่สำเร็จ ออเดอร์ยังไม่ได้บันทึก:',e);await lineFailedPopup();return}
    await postJson(CK.sheetApi,customerData());
    $i('completebtn').disabled=true;
    try{await printLabel()}
    catch(e){console.error(e);$i('receiptStatus').textContent='บันทึกคำสั่งซื้อแล้ว แต่สร้าง PDF ไม่สำเร็จ คุณยังดาวน์โหลดใบเสร็จได้';bootstrap.Modal.getOrCreateInstance('#receiptModal').show()}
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
  $i('recieveAmount').textContent=money(t);$i('recieveDiscount').textContent='0.00';$i('receiptNetAmount').textContent=money(t);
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
