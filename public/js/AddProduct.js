// Add Product modal and grid logic (no global navigate conflicts)

// Camera & OCR state
let ddMediaStream = null;
let ddCapturedPhotoDataURL = '';

async function ddStartCamera() {
  const video = document.getElementById('cameraStream');
  const tryStart = async (constraints) => {
    ddMediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    if (video) {
      video.srcObject = ddMediaStream;
      await video.play();
    }
  };
  try {
    // Try environment (rear) camera where available
    await tryStart({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch (e1) {
    try {
      // Fallback: any available camera
      await tryStart({ video: true, audio: false });
    } catch (e2) {
      console.error('Camera error:', e1, e2);
      alert('Unable to access camera. Please allow camera permission or use file upload.');
    }
  }
}
function ddStopCamera() {
  if (ddMediaStream) {
    ddMediaStream.getTracks().forEach(t => t.stop());
    ddMediaStream = null;
  }
}
function openCameraModal() {
  const modal = document.getElementById('cameraModal');
  if (!modal) return;
  modal.style.display = 'flex';
  // Reset canvas/view state
  const canvas = document.getElementById('cameraCanvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  ddCapturedPhotoDataURL = '';
  const status = document.getElementById('scanStatus');
  if (status) status.textContent = '';
  ddStartCamera();
}
function closeCameraModal() {
  const modal = document.getElementById('cameraModal');
  if (modal) modal.style.display = 'none';
  ddStopCamera();
}
function capturePhoto() {
  const video = document.getElementById('cameraStream');
  const canvas = document.getElementById('cameraCanvas');
  if (!video || !canvas) return;
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, w, h);
  ddCapturedPhotoDataURL = canvas.toDataURL('image/jpeg', 0.9);

  // Update preview in form
  const preview = document.getElementById('photoPreview');
  if (preview) {
    preview.src = ddCapturedPhotoDataURL;
    preview.style.display = 'block';
  }
}
function retakePhoto() {
  ddCapturedPhotoDataURL = '';
  const preview = document.getElementById('photoPreview');
  if (preview) preview.style.display = 'none';
  const canvas = document.getElementById('cameraCanvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}
async function useCapturedPhoto() {
  // If user didn't hit Capture, auto-capture once from the live video
  if (!ddCapturedPhotoDataURL) {
    const video = document.getElementById('cameraStream');
    if (video && (video.readyState >= 2)) {
      capturePhoto();
    }
  }
  if (!ddCapturedPhotoDataURL) {
    alert('No camera image available. Please allow camera or choose a file.');
    return;
  }
  // Set hidden input so submit handler can use it
  const hidden = document.getElementById('capturedPhotoDataURL');
  if (hidden) hidden.value = ddCapturedPhotoDataURL;

  // Try OCR if tesseract is available
  const status = document.getElementById('scanStatus');
  try {
    if (status) status.textContent = 'Scanning image for text...';
    if (window.Tesseract && typeof window.Tesseract.recognize === 'function') {
      const { data } = await window.Tesseract.recognize(ddCapturedPhotoDataURL, 'eng', { logger: m => {/* optional */ } });
      const text = (data && data.text) ? data.text : '';
      if (text) {
        // Heuristics: pick first reasonable word line for name, and ₹/price-looking number for price
        const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
        // Name guess: first line with alphabetic chars length >= 3
        const nameGuess = lines.find(l => /[A-Za-z]{3,}/.test(l));
        if (nameGuess && document.getElementById('productName')) {
          const existing = document.getElementById('productName').value.trim();
          if (!existing) document.getElementById('productName').value = nameGuess.substring(0, 50);
        }
        // Price guess: find something like 199, 199.00, ₹199
        const priceMatch = text.match(/(?:₹\s*)?(\d{1,4}(?:[\.,]\d{2})?)/);
        if (priceMatch && document.getElementById('sellingPrice')) {
          const val = priceMatch[1].replace(',', '.');
          if (!document.getElementById('sellingPrice').value) {
            document.getElementById('sellingPrice').value = parseFloat(val) || '';
          }
        }
      }
    }
  } catch (e) {
    console.warn('OCR failed:', e);
    if (status) status.textContent = 'Scan skipped (offline or model not loaded).';
    // Briefly show message then clear
    setTimeout(() => { if (status) status.textContent = ''; }, 1200);
  } finally {
    // Always proceed even if OCR fails
    closeCameraModal();
  }
}
function openForm() {
  const modal = document.getElementById("addProductFormContainer");
  if (modal) {
    modal.style.display = "flex";
    requestAnimationFrame(() => modal.classList.add('show'));
    document.body.classList.add('modal-open');
    if (!modal._backdropBound) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeForm();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('show')) closeForm();
      });
      modal._backdropBound = true;
    }
  }
  // Ensure preview is cleared on open for fresh state
  const preview = document.getElementById('photoPreview');
  if (preview) {
    preview.src = '';
    preview.style.display = 'none';
  }
  const hidden = document.getElementById('capturedPhotoDataURL');
  if (hidden) hidden.value = '';
  // Re-bind change handler on open to be robust across re-renders
  const photoInput = document.getElementById('productPhoto');
  if (photoInput && !photoInput._ddBound) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) {
        if (preview) preview.style.display = 'none';
        if (hidden) hidden.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        if (hidden) hidden.value = dataUrl;
        if (preview) {
          preview.src = dataUrl;
          preview.style.display = 'block';
        }
      };
      reader.readAsDataURL(file);
    });
    photoInput._ddBound = true;
  }
}
function closeForm() {
  const modal = document.getElementById("addProductFormContainer");
  if (modal) {
    modal.classList.remove('show');
    modal.style.display = "none";
  }
  document.body.classList.remove('modal-open');

  const productGrid = document.getElementById("product-grid");
  const initialBtn = document.getElementById("initial-add-btn");
  if (productGrid && initialBtn) {
    if (productGrid.children.length === 0) {
      initialBtn.style.display = "flex"; // show middle button when no products
      productGrid.style.display = "none";
    }
  }
  // If user opened the form via Inventory's Add Product (sets currentPage to 'add-product'),
  // return them back to Inventory for continuity.
  if (typeof window.navManager !== 'undefined' && window.navManager.currentPage === 'add-product') {
    try { window.navManager.navigate('inventory'); } catch (_) { }
  }
}
function initAddProduct() {
  const productGrid = document.getElementById("product-grid");
  const initialBtn = document.getElementById("initial-add-btn");
  const addProductForm = document.getElementById("addProductForm");
  const btnOpenCam = document.getElementById('btnOpenCamera');
  const btnCapture = document.getElementById('btnCapturePhoto');
  const btnRetake = document.getElementById('btnRetakePhoto');
  const btnUse = document.getElementById('btnUsePhoto');
  const photoInput = document.getElementById('productPhoto');
  const hiddenPhoto = document.getElementById('capturedPhotoDataURL');
  const photoPreview = document.getElementById('photoPreview');

  // Cancel button handler inside modal
  const cancelBtn = document.querySelector('#addProductFormContainer .btn.cancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function (e) {
      e.preventDefault();
      closeForm();
    });
  }
  // Wire camera controls if present
  if (btnOpenCam) btnOpenCam.addEventListener('click', openCameraModal);
  if (btnCapture) btnCapture.addEventListener('click', capturePhoto);
  if (btnRetake) btnRetake.addEventListener('click', retakePhoto);
  if (btnUse) btnUse.addEventListener('click', useCapturedPhoto);

  // When user selects a file from PC, preview it and store a persistent data URL
  if (photoInput) {
    photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) {
        if (photoPreview) photoPreview.style.display = 'none';
        if (hiddenPhoto) hiddenPhoto.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result;
        if (hiddenPhoto) hiddenPhoto.value = dataUrl; // persist so submit uses this
        if (photoPreview) {
          photoPreview.src = dataUrl;
          photoPreview.style.display = 'block';
        }
      };
      reader.readAsDataURL(file);
    });
  }

  if (addProductForm) {
    addProductForm.addEventListener("submit", async function (e) {
      e.preventDefault();

      const name = document.getElementById("productName").value.trim();
      const category = document.getElementById("productCategory").value.trim();
      const price = parseFloat(document.getElementById("sellingPrice").value);
      const cost = parseFloat(document.getElementById("costPrice").value);
      const stock = parseFloat(document.getElementById("productStock").value);
      const sku = (document.getElementById("productSku")?.value || '').trim();
      const unit = document.getElementById("productUnit")?.value || 'pcs';
      const taxRate = parseFloat(document.getElementById("productTax")?.value || '0') || 0;
      const hsnCode = (document.getElementById("productHsn")?.value || '').trim();
      const batchNo = (document.getElementById("productBatch")?.value || '').trim();
      const expiryDate = (document.getElementById("productExpiry")?.value || '').trim();
      const photoInput = document.getElementById("productPhoto");
      const hiddenPhoto = document.getElementById('capturedPhotoDataURL');

      let photoURL = "images/dukkan.jpg"; // fallback existing asset
      const candidateFromCamera = (hiddenPhoto && hiddenPhoto.value) ? hiddenPhoto.value : '';
      if (candidateFromCamera) {
        photoURL = candidateFromCamera;
      } else if (photoInput && photoInput.files && photoInput.files[0]) {
        // Ensure we await reading the file as Data URL before proceeding
        try {
          const file = photoInput.files[0];
          photoURL = await new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(fr.result);
            fr.onerror = reject;
            fr.readAsDataURL(file);
          });
        } catch (_) {
          // Last resort: temporary object URL (will not persist across sessions)
          photoURL = URL.createObjectURL(photoInput.files[0]);
        }
      }

      // Persist to DataManager as source of truth
      if (window.dataManager) {
        const product = {
          sku,
          name,
          category,
          unit,
          taxRate,
          hsnCode,
          batchNo,
          expiryDate,
          quantity: stock + " " + unit,
          costPrice: isNaN(cost) ? 0 : cost,
          sellingPrice: isNaN(price) ? 0 : price,
          stock: isNaN(stock) ? 0 : stock,
          image: photoURL
        };
        const saved = window.dataManager.addProduct(product);

        // Create UI card
        if (productGrid) {
          const esc = window.escapeHtml || (s => String(s || ''));
          const card = document.createElement("div");
          card.classList.add("product-card");
          card.innerHTML = `
            <img src="${esc(saved.image)}" alt="${esc(saved.name)}">
            <h3>${esc(saved.name)}</h3>
            <p>${esc(saved.category)}</p>
            <p>₹${Number(saved.sellingPrice) || 0} | Stock: ${Number(saved.stock) || 0}</p>
          `;

          // Right-click to delete card (does not delete from storage)
          card.addEventListener("contextmenu", function (ev) {
            ev.preventDefault();
            if (confirm(`Delete product card: ${saved.name}?`)) {
              card.remove();
            }
          });

          productGrid.appendChild(card);
          productGrid.style.display = "grid";
          if (initialBtn) initialBtn.style.display = "none";
        }

        // After saving, go back to Inventory so the new product appears in the table
        if (typeof window.navManager !== 'undefined') {
          try { window.navManager.navigate('inventory'); } catch (_) { }
        }
      }

      // Reset and close
      addProductForm.reset();
      if (hiddenPhoto) hiddenPhoto.value = '';
      const preview = document.getElementById('photoPreview');
      if (preview) preview.style.display = 'none';
      closeForm();
      if (typeof window.navManager !== 'undefined') {
        try { window.navManager.navigate('inventory'); } catch (_) { }
      }
    });
  }
}

// Run initialization now if DOM is already ready; otherwise wait for DOMContentLoaded
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAddProduct);
} else {
  initAddProduct();
}