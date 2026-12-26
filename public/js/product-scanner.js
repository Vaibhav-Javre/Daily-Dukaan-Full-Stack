// Product Scanner - integrates with existing DataManager to add/restock inventory
// Requires: js/dataManager.js, @tensorflow/tfjs, @tensorflow-models/mobilenet

let psStream = null;
let psModel = null;
let psVideoReady = false;

const $ = (id) => document.getElementById(id);

async function psStartCamera() {
  try {
    psStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const video = $('video');
    // In this page, our video element has id="video"
    const v = $('video') || $('video');
    const cam = $('video') || $('video');
    const vid = $('video') || $('video');
    const el = $('video');
    const camera = $('video');
    const videoEl = $('video');
    const node = document.getElementById('video');
    if (node) {
      node.srcObject = psStream;
      // Wait for metadata to ensure videoWidth/Height are available
      await node.play();
      if (Number(node.videoWidth) === 0 || Number(node.videoHeight) === 0) {
        await new Promise(resolve => {
          const onMeta = () => { node.removeEventListener('loadedmetadata', onMeta); resolve(); };
          node.addEventListener('loadedmetadata', onMeta);
          // Fallback timeout
          setTimeout(resolve, 150);
        });
      }
      psVideoReady = true;
    }
    $('status').textContent = 'Camera started. Aim at a product/label and click Capture & Scan.';
  } catch (e) {
    console.error('Camera error', e);
    $('status').textContent = 'Unable to access camera. Please allow permission or use a supported browser.';
  }
}

function psStopCamera() {
  if (psStream) {
    psStream.getTracks().forEach(t => t.stop());
    psStream = null;
    $('status').textContent = 'Camera stopped.';
  }
  psVideoReady = false;
}

async function psLoadModel() {
  try {
    psModel = await mobilenet.load();
    $('status').textContent = 'Model loaded! Start camera and scan a product.';
  } catch (e) {
    console.error('Model load error:', e);
    $('status').textContent = 'Failed to load model. Check internet connection.';
  }
}

function updateInventoryList() {
  const list = $('inventoryList');
  if (!list || !window.dataManager) return;
  const products = window.dataManager.getProducts();
  if (!products.length) {
    list.innerHTML = '<div class="text-gray-500">No products yet.</div>';
    return;
  }
  list.innerHTML = products
    .map(p => `<div class="flex justify-between border-b py-1"><span>${p.name}</span><span>₹${p.sellingPrice} · Stock: ${p.stock}</span></div>`) 
    .join('');
}

function normalize(str) {
  return (str || '').toLowerCase().trim();
}

function findSimilarProduct(name) {
  const n = normalize(name);
  const products = window.dataManager.getProducts();
  // Exact or includes match
  let best = null;
  for (const p of products) {
    const pn = normalize(p.name);
    if (pn === n || pn.includes(n) || n.includes(pn)) {
      best = p; break;
    }
  }
  return best;
}

function setPreviewFromCanvas() {
  const canvas = $('canvas');
  if (!canvas) return;
  const dataURL = canvas.toDataURL('image/jpeg', 0.9);
  $('imgData').value = dataURL;
  const img = $('imgPreview');
  if (img) {
    img.src = dataURL;
    img.classList.remove('hidden');
  }
}

// When a user selects a file from PC, show preview and store as data URL
function handleUploadFileChange(e) {
  const input = e?.target || $('uploadFile');
  if (!input || !input.files || !input.files[0]) {
    return;
  }
  const file = input.files[0];
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const img = $('imgPreview');
    if (img) {
      img.src = dataUrl;
      img.classList.remove('hidden');
    }
    const hidden = $('imgData');
    if (hidden) hidden.value = dataUrl;
    const status = $('status');
    if (status) status.textContent = 'Image selected from files. You can edit details and Save to inventory.';
  };
  reader.readAsDataURL(file);
}

async function handleCaptureAndScan() {
  // Ensure camera is started
  if (!psVideoReady || !psStream) {
    $('status').textContent = 'Please start the camera first, then click Capture & Scan.';
    return;
  }
  if (!psModel) {
    $('status').textContent = 'Loading model...';
    await psLoadModel();
  }
  const video = $('video');
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  // Ensure video has valid dimensions before capturing
  if (!psVideoReady || !video || !Number(video.videoWidth)) {
    // Try to wait briefly for readiness
    await new Promise(r => setTimeout(r, 120));
  }
  const vw = Number(video?.videoWidth) || 640;
  const vh = Number(video?.videoHeight) || 480;
  canvas.width = vw;
  canvas.height = vh;
  ctx.drawImage(video, 0, 0, vw, vh);

  // Immediately capture into preview and store image before scanning
  setPreviewFromCanvas();
  $('loading').classList.remove('hidden');
  $('status').textContent = 'Image captured. Scanning...';

  try {
    // MobileNet can classify canvas element directly
    const predictions = await psModel.classify(canvas);
    if (predictions && predictions.length) {
      const top = predictions[0];
      $('detectedName').textContent = top.className;
      $('confidence').textContent = `(${(top.probability * 100).toFixed(1)}%)`;
      $('resultCard').classList.remove('hidden');

      // Prefill name and try to match existing inventory
      const match = findSimilarProduct(top.className);
      if (match) {
        $('fName').value = match.name;
        $('fPrice').value = match.sellingPrice || '';
        $('fCost').value = match.costPrice || '';
        $('fCategory').value = match.category || '';
        $('fQuantityLabel').value = match.quantity || '';
        $('status').textContent = 'Matched existing product. Adjust stock and details if needed, then Save.';
      } else {
        $('fName').value = top.className.split(',')[0];
        $('status').textContent = 'No exact match found. Enter details and Save to add new product.';
      }

      // Always set preview from current frame
    }
  } catch (e) {
    console.error('Scan error:', e);
    $('status').textContent = 'Scan failed. Try again.';
  } finally {
    if (loadingEl) loadingEl.classList.add('hidden');
  }
}

function clearForm() {
  $('saveForm').reset();
  const img = $('imgPreview');
  if (img) img.classList.add('hidden');
  $('resultCard').classList.add('hidden');
  $('status').textContent = 'Form cleared.';
}

function handleSaveToInventory(e) {
  e.preventDefault();
  if (!window.dataManager) {
    alert('DataManager not available');
    return;
  }

  const name = $('fName').value.trim();
  const price = parseFloat($('fPrice').value);
  const cost = parseFloat($('fCost').value);
  const qtyLabel = $('fQuantityLabel').value.trim();
  const addStock = parseInt($('fStock').value, 10) || 0;
  const category = $('fCategory').value.trim();
  const imgData = $('imgData').value;

  if (!name || !(addStock > 0)) {
    $('saveStatus').textContent = 'Please provide product name and stock to add.';
    return;
  }

  const existing = findSimilarProduct(name);
  if (existing) {
    // Update stock and optionally details
    const updated = {
      stock: (existing.stock || 0) + addStock,
    };
    if (!isNaN(price)) updated.sellingPrice = price;
    if (!isNaN(cost)) updated.costPrice = cost;
    if (qtyLabel) updated.quantity = qtyLabel;
    if (category) updated.category = category;
    if (imgData) updated.image = imgData; // use captured image if provided

    window.dataManager.updateProduct(existing.id, updated);
    $('saveStatus').textContent = `Updated '${existing.name}' stock by +${addStock}.`;
  } else {
    // Add new product
    const product = {
      name: name,
      category: category || 'Uncategorized',
      quantity: qtyLabel || '',
      costPrice: isNaN(cost) ? 0 : cost,
      sellingPrice: isNaN(price) ? 0 : price,
      stock: addStock,
      image: imgData || 'images/dukkan.jpg'
    };
    const saved = window.dataManager.addProduct(product);
    $('saveStatus').textContent = `Added new product '${saved.name}' with stock ${addStock}.`;
  }

  updateInventoryList();
}

// Wire up events on load
window.addEventListener('DOMContentLoaded', () => {
  // Initial listing
  updateInventoryList();

  $('startBtn').addEventListener('click', psStartCamera);
  $('stopBtn').addEventListener('click', psStopCamera);
  $('captureBtn').addEventListener('click', handleCaptureAndScan);
  $('clearBtn').addEventListener('click', clearForm);
  $('saveForm').addEventListener('submit', handleSaveToInventory);
  const up = $('uploadFile');
  if (up) up.addEventListener('change', handleUploadFileChange);

});
