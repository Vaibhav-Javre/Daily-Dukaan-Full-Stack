// Navigation System for DailyDukaan
class NavigationManager {
    constructor() {
        this.currentPage = 'home';
        this.currentEditProductId = null;
        this.pendingEditImageDataUrl = null;
        this.initializeNavigation();
    }


    // ===== Bill Preview Modal Helpers =====
    openBillPreviewModal(sale) {
        const modal = document.getElementById('billPreviewModal');
        const content = document.getElementById('billPreviewContent');
        const btnPrint = document.getElementById('btnPrintBill');
        const btnThermal = document.getElementById('btnPrintThermal');
        const btnWhatsapp = document.getElementById('btnWhatsappBill');
        const btnCancel = document.getElementById('btnCancelBill');
        const btnClose = document.getElementById('btnCloseBillPreview');
        if (!modal || !content) return;

        content.innerHTML = this.buildBillPreviewHTML(sale);
        modal.classList.add('show');
        modal.setAttribute('aria-hidden', 'false');

        if (btnCancel) btnCancel.onclick = () => this.closeBillPreviewModal();
        if (btnClose) btnClose.onclick = () => this.closeBillPreviewModal();
        if (btnPrint) btnPrint.onclick = () => {
            document.body.classList.remove('thermal-print');
            window.print();
            this.closeBillPreviewModal();
        };
        if (btnThermal) btnThermal.onclick = () => {
            document.body.classList.add('thermal-print');
            window.print();
            setTimeout(() => document.body.classList.remove('thermal-print'), 500);
            this.closeBillPreviewModal();
        };
        if (btnWhatsapp) btnWhatsapp.onclick = () => this.shareBillOnWhatsApp(sale);

        modal.addEventListener('click', (e) => {
            if (e.target === modal) this.closeBillPreviewModal();
        }, { once: true });
    }

    shareBillOnWhatsApp(sale) {
        const storeName = localStorage.getItem('storeName') || 'DailyDukaan';
        const itemsText = (sale.items || []).map(i => `• ${i.name} (${i.quantity} ${i.unit || 'pcs'}) = ₹${Number(i.total || 0).toFixed(2)}`).join('\n');
        const msg = `*${storeName} - Digital Bill*\nBill #: ${sale.billNo}\nCustomer: ${sale.customerName || 'Walk-in'}\n\n${itemsText}\n\n*Total Paid: ₹${Number(sale.total || 0).toFixed(2)}*\nThank you for shopping with us!`;
        const phone = String(sale.customerPhone || '').replace(/\D/g, '');
        const waPhone = phone.length === 10 ? `91${phone}` : phone;
        window.apiFetch('/api/notifications/send', {
            method: 'POST',
            body: JSON.stringify({ channel: 'whatsapp', recipient: waPhone, message: msg })
        }).catch(() => {});
        const url = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        window.open(url, '_blank', 'noopener');
    }

    closeBillPreviewModal() {
        const modal = document.getElementById('billPreviewModal');
        if (!modal) return;
        document.body.classList.remove('thermal-print');
        modal.classList.remove('show');
        modal.setAttribute('aria-hidden', 'true');
    }

    buildBillPreviewHTML(sale) {
        const esc = window.escapeHtml || (s => String(s || ''));
        const fmt = (n) => Number(n || 0).toFixed(2);
        const dateStr = new Date().toLocaleString();
        const storeName = localStorage.getItem('storeName') || 'DailyDukaan';
        const gstin = localStorage.getItem('storeGstin') || '';

        const itemsRows = (sale.items || []).map(i => `
            <tr>
                <td>${esc(i.name)}${i.hsnCode ? `<br><small style="color:#64748b;">HSN: ${esc(i.hsnCode)}</small>` : ''}</td>
                <td>${Number(i.quantity) || 0} ${esc(i.unit || 'pcs')}</td>
                <td>₹${fmt(i.price)}</td>
                <td>₹${fmt(i.total)}</td>
            </tr>
        `).join('');
        const subtotal = (sale.items || []).reduce((s, i) => s + ((Number(i.price) || 0) * (Number(i.quantity) || 0)), 0);
        const totalTax = Number(sale.totalTax) || 0;
        const cgst = totalTax / 2;
        const sgst = totalTax / 2;
        const discount = Number(sale.discountAmount) || 0;
        const grand = Number(sale.total ?? (subtotal + totalTax - discount));

        return `
            <div class="bill-header">
              <div class="bill-brand">
                <img src="images/logo3.png" alt="Brand" />
                <div class="title">
                  <div class="name">${esc(storeName)}</div>
                  <div class="tag">Your Trusted Neighborhood Store</div>
                  ${gstin ? `<div class="tag"><strong>GSTIN:</strong> ${esc(gstin)}</div>` : ''}
                </div>
              </div>
              <div class="bill-meta">
                <div><span class="strong">Bill #</span> ${esc(sale.billNo)}</div>
                <div><span class="strong">Date:</span> ${esc(dateStr)}</div>
              </div>
            </div>
            <div class="bill-customer">
              <div class="field"><strong>Customer:</strong> ${esc(sale.customerName || 'Walk-in Customer')}</div>
              <div class="field"><strong>Phone:</strong> ${esc(sale.customerPhone || '-')}</div>
            </div>
            <table class="bill-items-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Price</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRows}
              </tbody>
            </table>
            <div class="bill-summary">
              <div class="row"><span>Subtotal</span><span>₹${fmt(subtotal)}</span></div>
              ${totalTax > 0 ? `<div class="row"><span>CGST</span><span>₹${fmt(cgst)}</span></div><div class="row"><span>SGST</span><span>₹${fmt(sgst)}</span></div>` : `<div class="row"><span>Tax (GST)</span><span>₹0.00</span></div>`}
              ${discount > 0 ? `<div class="row" style="color:#16a34a;"><span>Discount</span><span>-₹${fmt(discount)}</span></div>` : ''}
              <div class="row grand"><span>Grand Total</span><span>₹${fmt(grand)}</span></div>
            </div>
        `;
    }

    // Open the separate scanner page to add/restock via camera
    openScanner() {
        // Navigate in the same tab
        window.location.href = 'product-scanner.html';
    }

    initializeNavigation() {
        // Check if user is logged in
        this.checkAuthStatus();
        
        // Apply translations (header/footer static labels)
        this.applyTranslations();

        // Apply theme on load
        this.applyTheme();

        // Wire Edit Product modal controls if present
        const btnCloseEdit = document.getElementById('btnCloseEditProduct');
        const btnCancelEdit = document.getElementById('btnCancelEditProduct');
        const btnSaveChanges = document.getElementById('btnSaveProductChanges');
        const inputImage = document.getElementById('epImage');
        const btnRemoveImg = document.getElementById('btnRemoveProductImage');
        btnCloseEdit?.addEventListener('click', () => this.closeEditProductModal());
        btnCancelEdit?.addEventListener('click', () => this.closeEditProductModal());
        btnSaveChanges?.addEventListener('click', () => this.saveEditedProduct());
        inputImage?.addEventListener('change', (e) => this.handleEditImageChange(e));
        btnRemoveImg?.addEventListener('click', () => this.removeEditImage());
    }

    checkAuthStatus() {
        const isLoggedIn = localStorage.getItem("userLoggedIn") === "true";
        const token = localStorage.getItem("auth_token");
        const currentPath = window.location.pathname;

        const publicPages = [
            '/', '/index.html', '/language.html', '/login.html', '/signup.html',
            '/shopkeeper-login.html', '/shopkeeper-signup.html', '/shopkeeper-login', '/shopkeeper-signup',
            '/customer-login.html', '/customer-signup.html', '/customer-login', '/customer-signup'
        ];
        const isPublicPage = publicPages.some(page => currentPath === page || currentPath.endsWith(page));

        if ((!isLoggedIn || !token) && !isPublicPage) {
            window.location.href = 'shopkeeper-login.html';
            return;
        }
    }

    navigate(page) {
        this.currentPage = page;
        
        switch(page) {
            case 'home':
                this.showHomeContent();
                break;
            case 'dashboard':
                this.showDashboard();
                break;
            case 'inventory':
                this.showInventory();
                break;
            case 'barcode-billing':
                this.showBilling();
                break;
            case 'make-bill':
                this.showBilling();
                break;
            case 'pay-later-list':
                this.showPayLaterList();
                break;
            case 'add-product':
                this.showAddProduct();
                break;
            case 'profit-loss':
                this.showProfitLoss();
                break;
            case 'accounts':
                this.showAccounts();
                break;
            case 'settings':
                this.showSettings();
                break;
            case 'customer-orders':
                this.showCustomerOrders();
                break;
            case 'suppliers':
                this.showSuppliers();
                break;
            case 'logout':
                this.logout();
                break;
            default:
                console.warn('Unknown page:', page);
        }
        
        // Update active navigation items
        this.updateActiveNavigation(page);
    }

    showHomeContent() {
        const content = document.getElementById('content');
        if (!content) return;
        const t = this.t.bind(this);
        
        content.innerHTML = `
            <div class="home-content">
                <div class="welcome-section">
                    <h2>Welcome back, ${window.escapeHtml((localStorage.getItem('userFullName') || localStorage.getItem('username') || 'User').split('@')[0])}!</h2>
                    <p>${t('analyticsTitle')}</p>
                </div>
                
                <div class="stats-grid">
                    <div class="stat-card">
                        <i class="fas fa-rupee-sign"></i>
                        <div class="stat-info">
                            <h3>₹${this.getTodaysRevenue()}</h3>
                            <p>${t('revenueLabel')}</p>
                        </div>
                    </div>
                    <div class="stat-card">
                        <i class="fas fa-shopping-cart"></i>
                        <div class="stat-info">
                            <h3>${this.getTodaysSalesCount()}</h3>
                            <p>${t('salesCountLabel')}</p>
                        </div>
                    </div>
                    <div class="stat-card">
                        <i class="fas fa-boxes"></i>
                        <div class="stat-info">
                            <h3>${this.getTotalProducts()}</h3>
                            <p>${t('inventory')}</p>
                        </div>
                    </div>
                    <div class="stat-card" id="lowStockCard" style="cursor:pointer;">
                        <i class="fas fa-exclamation-triangle"></i>
                        <div class="stat-info">
                            <h3 id="lowStockCountHome">${this.getLowStockCount()}</h3>
                            <p>${t('lowStockAlert')}</p>
                        </div>
                    </div>
                    <div class="stat-card">
                        <i class="fas fa-money-bill-wave"></i>
                        <div class="stat-info">
                            <h3>₹<span id="totalPaidAmount">0.00</span></h3>
                            <p>${t('todaysPaid')}</p>
                        </div>
                    </div>
                    <div class="stat-card">
                        <i class="fas fa-hand-holding-usd"></i>
                        <div class="stat-info">
                            <h3>₹<span id="totalPendingAmount">0.00</span></h3>
                            <p>${t('todaysPending')}</p>
                        </div>
                    </div>
                    <div class="stat-card" id="expiringCard" style="cursor:pointer;" onclick="navManager.openExpiringModal()">
                        <i class="fas fa-calendar-times"></i>
                        <div class="stat-info">
                            <h3>${window.dataManager.getExpiringProducts(7).length}</h3>
                            <p>${t('expiringSoon')}</p>
                        </div>
                    </div>
                </div>
                
                <div class="quick-actions">
                    <h3>${t('home')}</h3>
                    <div class="action-buttons">
                        <button class="action-btn" onclick="navManager.navigate('make-bill')">
                            <i class="fas fa-receipt"></i>
                            ${t('createBill')}
                        </button>
                        <button class="action-btn" onclick="openForm()">
                            <i class="fas fa-plus-circle"></i>
                            ${t('addProducts')}
                        </button>
                        <button class="action-btn" onclick="navManager.navigate('inventory')">
                            <i class="fas fa-boxes"></i>
                            ${t('inventoryManagement')}
                        </button>
                        <button class="action-btn" onclick="navManager.navigate('customer-orders')">
                            <i class="fas fa-shopping-bag"></i>
                            Customer Orders
                        </button>
                        <button class="action-btn" onclick="navManager.navigate('suppliers')">
                            <i class="fas fa-truck-loading"></i>
                            Suppliers &amp; Restock
                        </button>
                        <button class="action-btn" onclick="navManager.openScanner()">
                            <i class="fas fa-barcode"></i>
                            Barcode / AI Scanner
                        </button>
                    </div>
                </div>
            </div>
        `;
        // Bind low stock card click to open modal
        document.getElementById('lowStockCard')?.addEventListener('click', () => this.openLowStockModal());
        // Populate paid/pending amounts (today) on initial render
        this.updatePaidPendingSummaries();
    }

    showDashboard() {
        const content = document.getElementById('content');
        if (!content) return;
        const t = this.t.bind(this);
        
        content.innerHTML = `
            <div class="dashboard-content">
                <div class="dashboard-header">
                    <h2>${t('analyticsTitle')}</h2>
                    <div class="date-filter">
                        <select id="dateFilter" onchange="navManager.updateDashboard()">
                            <option value="today">${t('today')}</option>
                            <option value="week">${t('thisWeek')}</option>
                            <option value="month">${t('thisMonth')}</option>
                            <option value="year">${t('thisYear')}</option>
                        </select>
                    </div>
                </div>
                
                <div class="analytics-grid">
                    <div class="analytics-card">
                        <h3>${t('revenueLabel')}</h3>
                        <div class="metric">₹<span id="revenue">0</span></div>
                    </div>
                    <div class="analytics-card">
                        <h3>${t('profitLabel')}</h3>
                        <div class="metric">₹<span id="profit">0</span></div>
                    </div>
                    <div class="analytics-card">
                        <h3>${t('salesCountLabel')}</h3>
                        <div class="metric"><span id="salesCount">0</span></div>
                    </div>
                    <div class="analytics-card">
                        <h3>${t('avgSaleLabel')}</h3>
                        <div class="metric">₹<span id="avgSale">0</span></div>
                    </div>
                    <div class="analytics-card">
                        <h3>${t('paidLabel')}</h3>
                        <div class="metric">₹<span id="paidAmountMetric">0</span></div>
                    </div>
                    <div class="analytics-card">
                        <h3>${t('pendingLabel')}</h3>
                        <div class="metric">₹<span id="pendingAmountMetric">0</span></div>
                    </div>
                </div>
                
                <div class="charts-section">
                    <div class="chart-container">
                        <h3>${t('topSellingProducts')}</h3>
                        <div id="topProducts"></div>
                    </div>
                    <div class="chart-container">
                        <h3>${t('lowStockAlert')}</h3>
                        <div id="lowStockProducts"></div>
                    </div>
                </div>
            </div>
        `;
        
        this.updateDashboard();
    }

    showInventory() {
        const content = document.getElementById('content');
        if (!content) return;
        const t = this.t.bind(this);
        const products = window.dataManager.getProducts();
        const categories = window.dataManager.getCategories();
        
        content.innerHTML = `
            <div class="inventory-content">
                <div class="inventory-header">
                    <h2>${t('inventoryManagement')}</h2>
                    <div class="header-actions" style="display:flex; gap:10px; flex-wrap:wrap;">
                        <button class="add-btn" onclick="openForm()">
                            <i class="fas fa-plus"></i> ${t('addProducts')}
                        </button>
                        <button class="add-btn" onclick="navManager.navigate('suppliers')" style="background:#00B2B2;">
                            <i class="fas fa-truck-loading"></i> Restock Purchase
                        </button>
                        <button class="add-btn" onclick="navManager.exportInventoryCSV()" style="background:#2e8b57;">
                            <i class="fas fa-file-csv"></i> Export CSV
                        </button>
                        <button class="add-btn" onclick="navManager.openScanner()" style="background:#475569;">
                            <i class="fas fa-camera"></i> AI Scanner
                        </button>
                    </div>
                </div>
                
                <div class="inventory-filters">
                    <input type="text" id="inventorySearch" placeholder="${t('searchPlaceholder')}" 
                           oninput="navManager.filterInventory()">
                    <select id="categoryFilter" onchange="navManager.filterInventory()">
                        <option value="">${t('allCategories')}</option>
                        ${categories.map(cat => `<option value="${cat.name}">${cat.name}</option>`).join('')}
                    </select>
                </div>
                
                <div class="inventory-table">
                    <table>
                        <thead>
                            <tr>
                                <th>${t('image')}</th>
                                <th>${t('nameLabel')}</th>
                                <th>${t('category')}</th>
                                <th>${t('stock')}</th>
                                <th>${t('costPrice')}</th>
                                <th>${t('sellingPrice')}</th>
                                <th>${t('profit')}</th>
                                <th>${t('actions')}</th>
                            </tr>
                        </thead>
                        <tbody id="inventoryTableBody">
                            ${this.generateInventoryRows(products)}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        // Ensure search/select are wired even if inline attributes are stripped by the browser
        document.getElementById('inventorySearch')?.addEventListener('input', () => this.filterInventory());
        document.getElementById('categoryFilter')?.addEventListener('change', () => this.filterInventory());

        // Re-bind Add Product modal form and camera controls now that the DOM has been re-rendered
        if (typeof window.initAddProduct === 'function') {
            try { window.initAddProduct(); } catch (_) {}
        }
    }

    showBilling() {
        const content = document.getElementById('content');
        if (!content) return;
        const t = this.t.bind(this);
        const esc = window.escapeHtml || (s => String(s || ''));
        const khataCustomers = window.dataManager.getCustomers();
        const customerOptions = khataCustomers.map(c => `<option value="${esc(c.name)}" data-phone="${esc(c.phone || '')}">${esc(c.phone || '')}</option>`).join('');

        content.innerHTML = `
            <div class="billing-content">
                <div class="billing-header">
                    <h2>${t('createBill')}</h2>
                    <div class="bill-info">
                        <span>Bill #${this.generateBillNumber()}</span>
                        <span>${new Date().toLocaleDateString()}</span>
                        <span class="muted" style="font-size:12px;">Tip: Press <b>/</b> to search</span>
                    </div>
                </div>
                
                <div class="billing-main">
                    <div class="product-selection">
                        <div class="search-section" style="display:flex; gap:8px; align-items:center;">
                            <input type="text" id="productSearch" placeholder="Scan barcode or search products..." style="flex:1; min-width:0;"
                                   oninput="navManager.searchBillingProducts()" onkeydown="navManager.handleBillingBarcodeEnter(event)">
                            <button type="button" class="btn-secondary" onclick="navManager.scanBarcodeForBill()" title="Camera Barcode Scan" style="white-space:nowrap; padding:10px 12px; flex-shrink:0;">
                                <i class="fas fa-barcode"></i> Scan
                            </button>
                        </div>
                        <div id="heldBillsBar" style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;"></div>
                        <div class="products-grid" id="billingProductsGrid">
                            ${this.generateBillingProductCards()}
                        </div>
                    </div>
                    
                    <div class="bill-section">
                        <div class="customer-info">
                            <input type="text" id="customerName" list="khataCustomerOptions" placeholder="${t('customerNamePH')}" oninput="navManager.autoFillKhataPhone(this.value)">
                            <datalist id="khataCustomerOptions">${customerOptions}</datalist>
                            <input type="tel" id="customerPhone" placeholder="${t('customerPhonePH')}">
                        </div>
                        
                        <div class="bill-items">
                            <table>
                                <thead>
                                    <tr>
                                        <th>${t('productName')}</th>
                                        <th>${t('quantity')}</th>
                                        <th>${t('price')}</th>
                                        <th>${t('total')}</th>
                                        <th>${t('action')}</th>
                                    </tr>
                                </thead>
                                <tbody id="billItemsBody">
                                </tbody>
                            </table>
                        </div>
                        
                        <div class="bill-total">
                            <div class="total-row">
                                <span>${t('subtotal')}:</span>
                                <strong>₹<span id="subtotal">0.00</span></strong>
                            </div>
                            <div class="total-row" style="gap:8px;">
                                <label for="billDiscount" style="font-size:13px;">Discount (₹):</label>
                                <input type="number" id="billDiscount" min="0" step="1" value="0" style="width:90px; padding:4px 8px; border:1px solid #cbd5e1; border-radius:6px; text-align:right;" oninput="navManager.recalcBillTotals()">
                            </div>
                            <div class="total-row" style="gap:8px;">
                                <label style="font-size:13px; display:flex; align-items:center; gap:6px; cursor:pointer;">
                                    <input type="checkbox" id="billIncludeGst" onchange="navManager.recalcBillTotals()"> Apply Item GST (CGST+SGST)
                                </label>
                                <strong>₹<span id="tax">0.00</span></strong>
                            </div>
                            <div class="total-row grand-total">
                                <span>${t('total')}:</span>
                                <span>₹<span id="grandTotal">0.00</span></span>
                            </div>
                            <div class="total-row" style="gap:8px; margin-top:6px; padding-top:6px; border-top:1px dashed #e2e8f0;">
                                <label for="cashTendered" style="font-size:13px;">Cash Given (₹):</label>
                                <input type="number" id="cashTendered" min="0" step="1" placeholder="0" style="width:90px; padding:4px 8px; border:1px solid #cbd5e1; border-radius:6px; text-align:right;" oninput="navManager.recalcBillTotals()">
                            </div>
                            <div class="total-row" style="font-size:13px; color:#2e8b57; font-weight:700;">
                                <span>Change Return:</span>
                                <span>₹<span id="changeReturn">0.00</span></span>
                            </div>
                        </div>
                        
                        <div id="billAlert" style="color:#c62828; font-size:13px; min-height:18px; margin:8px 0 4px 0;"></div>
                        
                        <div class="bill-actions">
                            <button class="btn-secondary" onclick="navManager.clearBill()">${t('clearBtn')}</button>
                            <button class="btn-secondary" onclick="navManager.holdCurrentBill()" title="Park bill to serve next customer"><i class="fas fa-pause"></i> Hold Bill</button>
                            <button class="btn-primary" onclick="navManager.processBill()">${t('processBillBtn')}</button>
                            <button class="btn-warning" onclick="navManager.payLater()">${t('payLaterBtn')}</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        this.initializeBilling();
    }

    // Helper methods for data
    getTodaysRevenue() {
        const todaysSales = window.dataManager.getTodaysSales();
        return window.dataManager.getTotalRevenue(todaysSales).toFixed(2);
    }

    getTodaysSalesCount() {
        return window.dataManager.getTodaysSales().length;
    }

    getTotalProducts() {
        // Count only valid, unique products by numeric id to avoid counting
        // any null/invalid entries that might exist in localStorage
        const seen = new Set();
        return window.dataManager
            .getProducts()
            .filter(p => p && typeof p.id === 'number' && !seen.has(p.id) && (seen.add(p.id) || true))
            .length;
    }

    getLowStockCount() {
        return window.dataManager.getLowStockProducts(this.getLowStockThreshold()).length;
    }

    generateBillNumber() {
        const today = new Date();
        const dateStr = today.getFullYear().toString().substr(-2) + 
                       (today.getMonth() + 1).toString().padStart(2, '0') + 
                       today.getDate().toString().padStart(2, '0');
        const timeStr = today.getHours().toString().padStart(2, '0') + 
                       today.getMinutes().toString().padStart(2, '0');
        return `DD${dateStr}${timeStr}`;
    }

    generateInventoryRows(products) {
        const threshold = this.getLowStockThreshold();
        const t = this.t.bind(this);
        const esc = window.escapeHtml || (s => String(s || ''));
        return products.map(product => `
            <tr ${product.stock <= threshold ? 'class="low-stock"' : ''}>
                <td><img src="${esc(product.image || product.photo || 'images/logo3.png')}" alt="${esc(product.name)}" class="product-thumb"></td>
                <td>${esc(product.name)}</td>
                <td>${esc(product.category)}</td>
                <td>${Number(product.stock) || 0}</td>
                <td>₹${Number(product.costPrice) || 0}</td>
                <td>₹${Number(product.sellingPrice) || 0}</td>
                <td>₹${((Number(product.sellingPrice) || 0) - (Number(product.costPrice) || 0)).toFixed(2)}</td>
                <td>
                    <button onclick="navManager.quickRestock(${Number(product.id)}, 10)" class="btn-edit" title="Quick Restock +10" style="background:#e8f5e9; color:#2e8b57; font-weight:700;">
                        +10
                    </button>
                    <button onclick="navManager.editProduct(${Number(product.id)})" class="btn-edit" title="${t('edit')}">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button onclick="navManager.deleteProduct(${Number(product.id)})" class="btn-delete" title="${t('delete')}">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `).join('');
    }

    generateBillingProductCards() {
        const t = this.t.bind(this);
        const esc = window.escapeHtml || (s => String(s || ''));
        const products = window.dataManager.getProducts().filter(p => p.stock > 0);
        return products.map(product => `
            <div class="billing-product-card" onclick="navManager.addToBill(${Number(product.id)})">
                <img src="${esc(product.image || product.photo || 'images/logo3.png')}" alt="${esc(product.name)}">
                <h4>${esc(product.name)}</h4>
                <p>${esc(product.quantity || '')}</p>
                <span class="price">₹${Number(product.sellingPrice) || 0}</span>
                <span class="stock">${t('stock')}: ${Number(product.stock) || 0}</span>
            </div>
        `).join('');
    }

    // Update analytics dashboard metrics and lists
    updateDashboard() {
        const range = (document.getElementById('dateFilter') || { value: 'today' }).value;
        let sales = [];
        if (range === 'today') {
            sales = window.dataManager.getTodaysSales();
        } else if (range === 'week') {
            sales = window.dataManager.getWeeklySales();
        } else if (range === 'month') {
            sales = window.dataManager.getMonthlySales();
        } else if (range === 'year') {
            const startOfYear = new Date(new Date().getFullYear(), 0, 1);
            sales = window.dataManager.getSales().filter(s => new Date(s.date) >= startOfYear);
        }

        const revenue = window.dataManager.getTotalRevenue(sales);
        const profit = window.dataManager.getTotalProfit(sales);
        const salesCount = sales.length;
        const avgSale = salesCount ? (revenue / salesCount) : 0;

        const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = Number(val).toFixed(2).replace(/\.00$/, v=>v==='0.00'?'0.00':v); };
        setText('revenue', revenue);
        setText('profit', profit);
        const sc = document.getElementById('salesCount'); if (sc) sc.textContent = salesCount;
        setText('avgSale', avgSale);

        // Paid/Pending metrics for selected range
        const settlements = (typeof window.dataManager.getSettlements === 'function') ? window.dataManager.getSettlements() : [];
        const inRange = (d) => {
            const dt = new Date(d);
            if (range === 'today') return dt.toDateString() === new Date().toDateString();
            if (range === 'week') { const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate()-7); return dt >= weekAgo; }
            if (range === 'month') { const monthAgo = new Date(); monthAgo.setMonth(monthAgo.getMonth()-1); return dt >= monthAgo; }
            if (range === 'year') { const startOfYear = new Date(new Date().getFullYear(),0,1); return dt >= startOfYear; }
            return true;
        };
        const paidInRange = sales.filter(s => s.paymentStatus === 'paid').reduce((sum, s) => sum + (Number(s.total)||0), 0)
            + settlements.filter(x => inRange(x.date)).reduce((sum, x) => sum + (Number(x.amount)||0), 0);
        // Pending for the period (net) = sum of pending sales in range - settlements in range (not below 0)
        const pendingCreatedInRange = sales.filter(s => s.paymentStatus === 'pending').reduce((sum, s) => sum + (Number(s.total)||0), 0);
        const settledInRange = settlements.filter(x => inRange(x.date)).reduce((sum, x) => sum + (Number(x.amount)||0), 0);
        const pendingInRange = Math.max(0, pendingCreatedInRange - settledInRange);
        const setMetric = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = Number(val).toFixed(2); };
        setMetric('paidAmountMetric', paidInRange);
        setMetric('pendingAmountMetric', pendingInRange);

        // Top products and low stock lists
        const topProducts = window.dataManager.getTopSellingProducts(5);
        const lowStock = window.dataManager.getLowStockProducts(this.getLowStockThreshold());
        const topEl = document.getElementById('topProducts');
        const lowEl = document.getElementById('lowStockProducts');
        const tDash = this.t.bind(this);
        if (topEl) {
            topEl.innerHTML = topProducts.length ? topProducts.map(p => `<div class="list-item"><span>${p.name}</span><span>${p.soldQuantity}</span></div>`).join('') : `<div class="muted">${tDash('noData')}</div>`;
        }
        if (lowEl) {
            lowEl.innerHTML = lowStock.length ? lowStock.map(p => `<div class="list-item warning"><span>${p.name}</span><span>${p.stock}</span></div>`).join('') : `<div class="muted">${tDash('allGood')}</div>`;
        }
        // Also update Home card low stock count if present
        const lsc = document.getElementById('lowStockCountHome');
        if (lsc) lsc.textContent = window.dataManager.getLowStockProducts(this.getLowStockThreshold()).length;

        // Update paid/pending summaries on Home if present
        this.updatePaidPendingSummaries();
    }

    // Compute and display today's paid and today's pending (pay later) amounts
    updatePaidPendingSummaries() {
        const paidEl = document.getElementById('totalPaidAmount');
        const pendingEl = document.getElementById('totalPendingAmount');
        if (!paidEl && !pendingEl) return; // nothing to update on non-home pages

        const isSameDay = (iso) => new Date(iso).toDateString() === new Date().toDateString();
        const allSales = window.dataManager.getSales();
        const settlements = (typeof window.dataManager.getSettlements === 'function') ? window.dataManager.getSettlements() : [];

        // Today's paid = paid sales today + settlements today
        const paidSalesToday = allSales.filter(s => s && s.paymentStatus === 'paid' && isSameDay(s.date));
        const totalPaidSalesToday = paidSalesToday.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
        const totalSettledToday = settlements.filter(x => x && x.date && isSameDay(x.date))
            .reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
        const totalPaidToday = totalPaidSalesToday + totalSettledToday;

        // Today's pending (net) = pending sales created today - settlements today (not below 0)
        const pendingSalesToday = allSales.filter(s => s && s.paymentStatus === 'pending' && isSameDay(s.date));
        const totalPendingCreatedToday = pendingSalesToday.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
        const totalPendingToday = Math.max(0, totalPendingCreatedToday - totalSettledToday);

        if (paidEl) paidEl.textContent = totalPaidToday.toFixed(2);
        if (pendingEl) pendingEl.textContent = totalPendingToday.toFixed(2);
    }

    // Low Stock details popup
    openLowStockModal() {
        const modal = document.getElementById('lowStockModal');
        const listEl = document.getElementById('lowStockList');
        if (!modal || !listEl) return;
        const t = this.t.bind(this);
        // Set header title for low stock items
        const header = modal.querySelector('.modal-header h3');
        if (header) header.textContent = 'Low Stock Only';
        const items = window.dataManager.getLowStockProducts(this.getLowStockThreshold());
        if (items.length === 0) {
            listEl.innerHTML = `<div class="muted">${t('allGood')}</div>`;
        } else {
            listEl.innerHTML = items.map(p => `
                <div class="list-item" data-id="${p.id}">
                    <img src="${p.image}" alt="${p.name}" />
                    <div class="meta">
                        <strong>${p.name}</strong>
                        <span class="muted">${p.category} • ${p.quantity}</span>
                        <div style="display:flex; gap:8px; margin-top:6px;">
                          <button class="btn-secondary" data-action="restock" data-id="${p.id}">${t('restock')}</button>
                          <button class="btn-delete" data-action="delete" data-id="${p.id}">${t('removeItem')}</button>
                        </div>
                    </div>
                    <span class="badge">${t('stockLabel')}: ${p.stock}</span>
                </div>
            `).join('');
        }

        // Show modal and bind close events
        modal.classList.add('show');
        modal.setAttribute('aria-hidden', 'false');

        const btnClose = document.getElementById('btnCloseLowStock');
        btnClose?.addEventListener('click', () => this.closeLowStockModal());
        // Click on backdrop to close
        modal.addEventListener('click', (e) => {
            if (e.target === modal) this.closeLowStockModal();
        }, { once: true });

        // Handle actions (restock/delete) via event delegation
        listEl.addEventListener('click', (e) => {
            const target = e.target;
            if (!(target instanceof HTMLElement)) return;
            const action = target.getAttribute('data-action');
            const idStr = target.getAttribute('data-id');
            if (!action || !idStr) return;
            const id = parseInt(idStr, 10);
            if (action === 'restock') {
                // Ask user for the new stock value and update the product stock accordingly
                const currentProducts = window.dataManager.getProducts();
                const product = currentProducts.find(p => p.id === id);
                const currentStock = product && Number.isFinite(Number(product.stock)) ? Number(product.stock) : 0;
                const input = prompt('Enter new stock value for this item:', String(currentStock));
                if (input === null) {
                    return; // user cancelled
                }
                const newStock = parseInt(input, 10);
                if (!Number.isFinite(newStock) || newStock < 0) {
                    alert('Please enter a valid non-negative number for stock.');
                    return;
                }
                window.dataManager.updateProduct(id, { stock: newStock });
            } else if (action === 'delete') {
                if (confirm('Remove this product from inventory?')) {
                    window.dataManager.deleteProduct(id);
                }
            }
            // Refresh lists and UI after action
            this.updateDashboard();
            // Update Home low stock count if on home
            const lsc = document.getElementById('lowStockCountHome');
            if (lsc) lsc.textContent = window.dataManager.getLowStockProducts(this.getLowStockThreshold()).length;
            this.openLowStockModal(); // re-open to refresh contents
            if (this.currentPage === 'inventory') this.showInventory();
        }, { once: true });
    }

    closeLowStockModal() {
        const modal = document.getElementById('lowStockModal');
        if (!modal) return;
        modal.classList.remove('show');
        modal.setAttribute('aria-hidden', 'true');
    }

    // Inventory filtering
    filterInventory() {
        const q = (document.getElementById('inventorySearch')?.value || '').toLowerCase();
        const cat = (document.getElementById('categoryFilter')?.value || '');
        let products = window.dataManager.getProducts();
        if (cat) products = products.filter(p => p.category === cat);
        if (q) products = products.filter(p => (p.name + ' ' + p.category).toLowerCase().includes(q));
        const tbody = document.getElementById('inventoryTableBody');
        if (tbody) tbody.innerHTML = this.generateInventoryRows(products);
    }

    // Billing search
    searchBillingProducts() {
        const term = (document.getElementById('productSearch')?.value || '').toLowerCase();
        const t = this.t.bind(this);
        let products = window.dataManager.getProducts().filter(p => p.stock > 0);
        if (term) products = products.filter(p => (p.name + ' ' + p.category).toLowerCase().includes(term));
        const grid = document.getElementById('billingProductsGrid');
        if (grid) {
            grid.innerHTML = products.map(product => `
                <div class="billing-product-card" onclick="navManager.addToBill(${product.id})">
                    <img src="${product.image}" alt="${product.name}">
                    <h4>${product.name}</h4>
                    <p>${product.quantity}</p>
                    <span class="price">₹${product.sellingPrice}</span>
                    <span class="stock">${t('stock')}: ${product.stock}</span>
                </div>
            `).join('');
        }
    }

    // Inventory actions
    editProduct(id) {
        const product = window.dataManager.getProducts().find(p => p.id === id);
        if (!product) return;
        this.currentEditProductId = id;
        this.pendingEditImageDataUrl = null;
        this.openEditProductModal(product);
    }

    openEditProductModal(product) {
        const modal = document.getElementById('editProductModal');
        if (!modal) return;
        // Populate fields
        const imgPrev = document.getElementById('epImagePreview');
        const name = document.getElementById('epName');
        const cat = document.getElementById('epCategory');
        const sku = document.getElementById('epSku');
        const unit = document.getElementById('epUnit');
        const tax = document.getElementById('epTax');
        const batch = document.getElementById('epBatch');
        const expiry = document.getElementById('epExpiry');
        const cost = document.getElementById('epCost');
        const price = document.getElementById('epPrice');
        const stock = document.getElementById('epStock');
        if (imgPrev) imgPrev.src = product.image || '';
        if (name) name.value = product.name || '';
        if (cat) cat.value = product.category || '';
        if (sku) sku.value = product.sku || '';
        if (unit) unit.value = product.unit || 'pcs';
        if (tax) tax.value = String(product.taxRate || 0);
        if (batch) batch.value = product.batchNo || '';
        if (expiry) expiry.value = product.expiryDate || '';
        if (cost) cost.value = Number(product.costPrice || 0);
        if (price) price.value = Number(product.sellingPrice || 0);
        if (stock) stock.value = Number(product.stock || 0);

        // Show modal
        modal.classList.add('show');
        modal.setAttribute('aria-hidden', 'false');
    }

    closeEditProductModal() {
        const modal = document.getElementById('editProductModal');
        if (!modal) return;
        modal.classList.remove('show');
        modal.setAttribute('aria-hidden', 'true');
        this.currentEditProductId = null;
        this.pendingEditImageDataUrl = null;
        const input = document.getElementById('epImage');
        if (input) input.value = '';
    }

    handleEditImageChange(e) {
        const file = e.target && e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            this.pendingEditImageDataUrl = reader.result;
            const imgPrev = document.getElementById('epImagePreview');
            if (imgPrev) imgPrev.src = this.pendingEditImageDataUrl;
        };
        reader.readAsDataURL(file);
    }

    removeEditImage() {
        // Mark image to be cleared and update preview
        this.pendingEditImageDataUrl = '';
        const imgPrev = document.getElementById('epImagePreview');
        if (imgPrev) imgPrev.src = '';
        const input = document.getElementById('epImage');
        if (input) input.value = '';
    }

    saveEditedProduct() {
        const id = this.currentEditProductId;
        if (id == null) return;
        const products = window.dataManager.getProducts();
        const product = products.find(p => p.id === id);
        if (!product) { this.closeEditProductModal(); return; }

        const name = (document.getElementById('epName')?.value || '').trim();
        const category = (document.getElementById('epCategory')?.value || '').trim();
        const sku = (document.getElementById('epSku')?.value || '').trim();
        const unit = document.getElementById('epUnit')?.value || 'pcs';
        const taxRate = parseFloat(document.getElementById('epTax')?.value || '0') || 0;
        const batchNo = (document.getElementById('epBatch')?.value || '').trim();
        const expiryDate = (document.getElementById('epExpiry')?.value || '').trim();
        const costStr = document.getElementById('epCost')?.value || '';
        const priceStr = document.getElementById('epPrice')?.value || '';
        const stockStr = document.getElementById('epStock')?.value || '';
        const costPrice = parseFloat(costStr);
        const sellingPrice = parseFloat(priceStr);
        const stock = parseFloat(stockStr);

        const updated = {};
        if (name) updated.name = name;
        if (category) updated.category = category;
        updated.sku = sku;
        updated.unit = unit;
        updated.taxRate = taxRate;
        updated.batchNo = batchNo;
        updated.expiryDate = expiryDate;
        if (!isNaN(costPrice)) updated.costPrice = costPrice;
        if (!isNaN(sellingPrice)) updated.sellingPrice = sellingPrice;
        if (!isNaN(stock) && stock >= 0) updated.stock = stock;
        // If user selected a new image or explicitly removed it, apply that change
        if (this.pendingEditImageDataUrl !== null) {
            updated.image = this.pendingEditImageDataUrl; // can be '' to indicate no image
        }

        window.dataManager.updateProduct(id, updated);
        this.closeEditProductModal();
        if (this.currentPage === 'inventory') this.showInventory();
    }

    deleteProduct(id) {
        if (!confirm('Delete this product?')) return;
        window.dataManager.deleteProduct(id);
        this.showInventory();
    }

    // Show Add Product modal within dashboard
    showAddProduct() {
        const modal = document.getElementById('addProductFormContainer');
        if (modal) {
            // Ensure event handlers are attached before showing modal
            if (typeof window.initAddProduct === 'function') {
                try { window.initAddProduct(); } catch (_) {}
            }
            // Prefer the animated path via .show class if styles exist
            modal.style.display = 'flex';
            modal.classList.add('show');
            // If AddProduct.js provided openForm(), use it to keep behavior consistent
            if (typeof window.openForm === 'function') {
                try { window.openForm(); } catch (_) {}
            }
        } else {
            // If not on a page with modal, navigate to inventory first
            this.showInventory();
            setTimeout(() => {
                const m = document.getElementById('addProductFormContainer');
                if (m) {
                    if (typeof window.initAddProduct === 'function') {
                        try { window.initAddProduct(); } catch (_) {}
                    }
                    m.style.display = 'flex';
                    m.classList.add('show');
                    if (typeof window.openForm === 'function') {
                        try { window.openForm(); } catch (_) {}
                    }
                }
            }, 0);
        }
    }

    // Placeholder pages
    showPayLaterList() {
        const content = document.getElementById('content');
        if (!content) return;
        const t = this.t.bind(this);
        const customers = window.dataManager.getPayLaterCustomers();
        // Ensure edit modal exists once in DOM
        if (typeof this.ensurePayLaterEditModal === 'function') {
            try { this.ensurePayLaterEditModal(); } catch (_) {}
        }
        content.innerHTML = `
            <div class="inventory-content">
                <div class="inventory-header">
                    <h2>${t('payLaterCustomers')}</h2>
                    <div style="margin-left:auto;">
                        <button class="btn-secondary" id="btnShowPaidHistory"><i class="fas fa-list"></i> ${t('paidHistoryBtn')}</button>
                    </div>
                </div>

                <div class="inventory-filters paylater-inputs" style="align-items:flex-end;">
                    <div class="pl-field" style="flex:1 1 240px; min-width:220px;">
                        <label for="plName" class="pl-label">Customer Name</label>
                        <input type="text" id="plName" class="pl-input" placeholder="Enter full name" aria-label="Customer full name" />
                    </div>
                    <div class="pl-field" style="flex:1 1 200px; min-width:180px;">
                        <label for="plPhone" class="pl-label">Phone</label>
                        <input type="tel" id="plPhone" class="pl-input" placeholder="Enter phone (10 digits)" aria-label="Customer phone number" />
                    </div>
                    <div class="pl-field" style="flex:0 0 180px; min-width:150px;">
                        <label for="plAmount" class="pl-label">${t('pendingAmountLabel')}</label>
                        <input type="number" id="plAmount" class="pl-input" min="0" step="0.01" placeholder="0.00" />
                    </div>
                    <div class="pl-actions">
                        <button class="btn-primary pl-add" onclick="navManager.saveManualPayLaterCustomer()"><i class="fas fa-user-plus"></i> ${t('addPayLaterBtn')}</button>
                    </div>
                </div>
                <div id="plAlert" class="muted" style="color:#c62828; font-size:12px; min-height:16px; margin:4px 0 8px 0;"></div>
                <div class="muted" style="font-size:12px; margin:-8px 0 10px 0;">Tip: If the phone matches an existing customer, their pending amount will be increased.</div>

                <div class="inventory-table paylater-table">
                    <table>
                        <thead>
                            <tr>
                                <th style="width:34%">Name</th>
                                <th style="width:22%">Phone</th>
                                <th style="width:20%">Pending Amount</th>
                                <th style="width:24%">Actions</th>
                            </tr>
                        </thead>
                        <tbody id="payLaterTableBody">
                            ${customers.length ? customers.map(c => `
                                <tr>
                                  <td>${c.name || '-'}</td>
                                  <td>${c.phone || '-'}</td>
                                  <td>₹${Number(c.pendingAmount||0).toFixed(2)}</td>
                                  <td>
                                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                      <button class="btn-secondary" title="Khata Statement" data-action="ledger" data-id="${c.id}" style="padding:5px 8px;"><i class="fas fa-book"></i></button>
                                      <button class="btn-secondary" title="Send WhatsApp Reminder" data-action="remind" data-id="${c.id}" style="background:#25D366; color:#fff; border-color:#25D366; padding:5px 8px;"><i class="fab fa-whatsapp"></i></button>
                                      <button class="btn-edit" title="Edit" data-action="edit" data-id="${c.id}"><i class="fas fa-edit"></i></button>
                                      <button class="btn-primary" title="Mark Paid" data-action="paid" data-id="${c.id}" style="padding:5px 8px;"><i class="fas fa-check"></i></button>
                                      <button class="btn-delete" title="Delete/Settle" data-action="delete" data-id="${c.id}"><i class="fas fa-trash"></i></button>
                                    </div>
                                  </td>
                                </tr>
                            `).join('') : '<tr><td colspan="4" class="muted" style="text-align:center;">No pending customers</td></tr>'}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
        // Attach event delegation for edit/delete
        const tbody = document.getElementById('payLaterTableBody');
        if (tbody && !tbody._plBound) {
            tbody.addEventListener('click', (e) => {
                const t = e.target.closest('button');
                if (!t) return;
                const action = t.getAttribute('data-action');
                const idStr = t.getAttribute('data-id');
                const id = parseInt(idStr || '0', 10);
                if (!id || !action) return;
                if (action === 'edit') this.editPayLaterCustomer(id);
                else if (action === 'paid') this.markPayLaterAsPaid(id);
                else if (action === 'delete') this.deletePayLaterCustomer(id);
                else if (action === 'ledger') this.openKhataLedgerModal(id);
                else if (action === 'remind') this.sendWhatsAppKhataReminder(id);
            });
            tbody._plBound = true;
        }
        // Bind Paid History button
        document.getElementById('btnShowPaidHistory')?.addEventListener('click', () => this.openPaidHistoryModal());
    }

    showProfitLoss() {
        const content = document.getElementById('content');
        if (!content) return;
        if (localStorage.getItem('userRole') === 'cashier') {
            content.innerHTML = `<div class="card" style="padding:30px; text-align:center; max-width:500px; margin:30px auto;"><h3><i class="fas fa-lock" style="color:#d97706;"></i> Owner Access Only</h3><p class="muted">Profit margins and wholesale cost prices are restricted to the Shop Owner.</p></div>`;
            return;
        }
        const sales = window.dataManager.getSales();
        const products = window.dataManager.getProducts();

        const totalRevenue = window.dataManager.getTotalRevenue(sales);
        const totalProfit = window.dataManager.getTotalProfit(sales);
        const totalTax = sales.reduce((sum, s) => sum + (Number(s.totalTax) || 0), 0);
        const totalCost = Math.max(0, totalRevenue - totalTax - totalProfit);
        const marginPct = totalRevenue > 0 ? ((totalProfit / totalRevenue) * 100).toFixed(1) : '0.0';

        // Calculate item-level sales & profit
        const itemStats = {};
        sales.forEach(s => {
            (s.items || []).forEach(item => {
                const pid = item.productId;
                if (!itemStats[pid]) {
                    const prod = products.find(p => p.id === pid) || {};
                    itemStats[pid] = {
                        name: item.name || prod.name || 'Product',
                        category: prod.category || 'General',
                        quantity: 0,
                        revenue: 0,
                        costPrice: prod.costPrice || 0
                    };
                }
                itemStats[pid].quantity += (item.quantity || 1);
                itemStats[pid].revenue += (item.total || (item.price * item.quantity) || 0);
            });
        });

        const rows = Object.values(itemStats).map(it => {
            const cost = it.quantity * it.costPrice;
            const profit = it.revenue - cost;
            const margin = it.revenue > 0 ? ((profit / it.revenue) * 100).toFixed(1) : '0.0';
            return `
                <tr>
                    <td><strong>${it.name}</strong></td>
                    <td>${it.category}</td>
                    <td>${it.quantity}</td>
                    <td>₹${it.revenue.toFixed(2)}</td>
                    <td>₹${cost.toFixed(2)}</td>
                    <td style="color:${profit >= 0 ? '#16a34a' : '#dc2626'}; font-weight:700;">₹${profit.toFixed(2)}</td>
                    <td><strong>${margin}%</strong></td>
                </tr>
            `;
        }).join('');

        content.innerHTML = `
            <div class="profit-loss-content" style="padding: 15px; max-width: 1050px; margin: 0 auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 20px; flex-wrap:wrap; gap:12px;">
                    <h2><i class="fas fa-chart-line" style="color:#2e8b57;"></i> Profit &amp; Loss + GST Summary</h2>
                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                        <button class="btn secondary" onclick="navManager.exportGstr1CSV()" style="padding:8px 16px; font-size:0.9rem;">
                            <i class="fas fa-file-csv"></i> Export GSTR-1 CSV (Tax: ₹${totalTax.toFixed(2)})
                        </button>
                        <button class="btn primary" onclick="window.print()" style="padding:8px 16px; font-size:0.9rem;">
                            <i class="fas fa-print"></i> Print Statement
                        </button>
                    </div>
                </div>

                <div class="stats-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:14px; margin-bottom:24px;">
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">Total Revenue</div>
                        <h3 style="color:#2e8b57; font-size:1.6rem; margin:4px 0 0 0;">₹${totalRevenue.toFixed(2)}</h3>
                    </div>
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">Cost of Goods Sold</div>
                        <h3 style="color:#64748b; font-size:1.6rem; margin:4px 0 0 0;">₹${totalCost.toFixed(2)}</h3>
                    </div>
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">Net Gross Profit</div>
                        <h3 style="color:${totalProfit >= 0 ? '#16a34a' : '#dc2626'}; font-size:1.6rem; margin:4px 0 0 0;">₹${totalProfit.toFixed(2)}</h3>
                    </div>
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">Overall Profit Margin</div>
                        <h3 style="color:#0284c7; font-size:1.6rem; margin:4px 0 0 0;">${marginPct}%</h3>
                    </div>
                </div>

                <div class="card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 2px 10px rgba(0,0,0,0.04);">
                    <h3 style="margin-bottom:14px; font-size:1.15rem; color:#1e293b;"><i class="fas fa-boxes"></i> Product Profitability Analysis</h3>
                    <div style="overflow-x:auto;">
                        <table style="width:100%; border-collapse:collapse; font-size:0.92rem;">
                            <thead>
                                <tr style="background:#f8fafc; border-bottom:2px solid #e2e8f0; text-align:left;">
                                    <th style="padding:10px;">Product Name</th>
                                    <th style="padding:10px;">Category</th>
                                    <th style="padding:10px;">Units Sold</th>
                                    <th style="padding:10px;">Revenue</th>
                                    <th style="padding:10px;">Cost</th>
                                    <th style="padding:10px;">Net Profit</th>
                                    <th style="padding:10px;">Margin</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows || '<tr><td colspan="7" style="padding:20px; text-align:center; color:#64748b;">No billing sales recorded yet. Process bills to generate live profit and loss analysis.</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
    }

    showAccounts() {
        const content = document.getElementById('content');
        if (!content) return;
        const sales = window.dataManager.getSales();
        const customers = window.dataManager.getCustomers();

        let cashTotal = 0;
        let onlineTotal = 0;
        let payLaterTotal = 0;

        sales.forEach(s => {
            const amt = Number(s.total) || 0;
            if (s.paymentMethod === 'online') onlineTotal += amt;
            else if (s.paymentMethod === 'pay-later') payLaterTotal += amt;
            else cashTotal += amt;
        });

        const pendingKhataTotal = customers.reduce((sum, c) => sum + (Number(c.pendingAmount) || 0), 0);

        const rows = sales.slice().reverse().slice(0, 30).map(s => {
            const esc = window.escapeHtml || (x => String(x || ''));
            const dateStr = s.date ? new Date(s.date).toLocaleString() : 'N/A';
            const method = (s.paymentMethod || 'cash').toUpperCase();
            return `
                <tr style="border-bottom:1px solid #f1f5f9;">
                    <td style="padding:10px;"><strong>#${esc(s.billNo || s.id)}</strong></td>
                    <td style="padding:10px;">${esc(dateStr)}</td>
                    <td style="padding:10px;">${esc(s.customerName || 'Walk-in Customer')}</td>
                    <td style="padding:10px;"><span style="padding:3px 8px; border-radius:6px; font-size:0.8rem; background:#f1f5f9; font-weight:600;">${esc(method)}</span></td>
                    <td style="padding:10px; font-weight:700; color:#2e8b57; text-align:right;">₹${Number(s.total || 0).toFixed(2)}</td>
                </tr>
            `;
        }).join('');

        content.innerHTML = `
            <div class="accounts-content" style="padding: 15px; max-width: 1050px; margin: 0 auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 20px; flex-wrap:wrap; gap:12px;">
                    <h2><i class="fas fa-wallet" style="color:#2e8b57;"></i> Daily Cash &amp; Accounts Register</h2>
                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                        <button class="btn secondary" onclick="navManager.openCashTallyModal()" style="padding:8px 16px; font-size:0.9rem;">
                            <i class="fas fa-calculator"></i> Day-End Cash Tally
                        </button>
                        <button class="btn primary" onclick="navManager.exportAccountsCSV()" style="padding:8px 16px; font-size:0.9rem;">
                            <i class="fas fa-file-csv"></i> Export Sales (CSV)
                        </button>
                    </div>
                </div>

                <div class="stats-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:14px; margin-bottom:24px;">
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">💵 Cash in Drawer</div>
                        <h3 style="color:#16a34a; font-size:1.6rem; margin:4px 0 0 0;">₹${cashTotal.toFixed(2)}</h3>
                    </div>
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">📱 UPI / Online Collections</div>
                        <h3 style="color:#0284c7; font-size:1.6rem; margin:4px 0 0 0;">₹${onlineTotal.toFixed(2)}</h3>
                    </div>
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">📖 Outstanding Khata Due</div>
                        <h3 style="color:#d97706; font-size:1.6rem; margin:4px 0 0 0;">₹${pendingKhataTotal.toFixed(2)}</h3>
                    </div>
                    <div class="stat-card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:16px; flex-direction:column; align-items:flex-start; gap:4px;">
                        <div style="font-size:0.85rem; color:#64748b; font-weight:600;">🛍️ Total Recorded Sales</div>
                        <h3 style="color:#2e8b57; font-size:1.6rem; margin:4px 0 0 0;">₹${(cashTotal + onlineTotal + payLaterTotal).toFixed(2)}</h3>
                    </div>
                </div>

                <div class="card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:20px; box-shadow:0 2px 10px rgba(0,0,0,0.04);">
                    <h3 style="margin-bottom:14px; font-size:1.15rem; color:#1e293b;"><i class="fas fa-list-alt"></i> Recent Transactions Ledger</h3>
                    <div style="overflow-x:auto;">
                        <table style="width:100%; border-collapse:collapse; font-size:0.92rem;">
                            <thead>
                                <tr style="background:#f8fafc; border-bottom:2px solid #e2e8f0; text-align:left;">
                                    <th style="padding:10px;">Bill #</th>
                                    <th style="padding:10px;">Date & Time</th>
                                    <th style="padding:10px;">Customer Name</th>
                                    <th style="padding:10px;">Payment Mode</th>
                                    <th style="padding:10px; text-align:right;">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows || '<tr><td colspan="5" style="padding:20px; text-align:center; color:#64748b;">No transactions recorded yet.</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
    }

    exportAccountsCSV() {
        const sales = window.dataManager.getSales();
        if (!sales.length) {
            alert('No sales data to export.');
            return;
        }
        let csv = 'Bill No,Date,Customer,Payment Method,Payment Status,Total Amount (INR)\n';
        sales.forEach(s => {
            const dateStr = s.date ? new Date(s.date).toLocaleString().replace(/,/g, '') : '';
            csv += `"${s.billNo || s.id}","${dateStr}","${s.customerName || 'Walk-in'}","${s.paymentMethod || 'cash'}","${s.paymentStatus || 'paid'}","${Number(s.total || 0).toFixed(2)}"\n`;
        });
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `DailyDukaan_Accounts_Report_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    async showCustomerOrders() {
        const content = document.getElementById('content');
        if (!content) return;
        content.innerHTML = `
            <div class="orders-management" style="padding: 15px; max-width: 1000px; margin: 0 auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 18px; flex-wrap:wrap; gap:10px;">
                    <h2><i class="fas fa-shopping-bag" style="color:#2e8b57;"></i> Customer Online Orders</h2>
                    <div style="display:flex; gap:10px;">
                        <button class="btn primary" onclick="navManager.showCustomerOrders()" style="padding:6px 14px; font-size:0.9rem;">
                            <i class="fas fa-sync-alt"></i> Refresh Orders
                        </button>
                    </div>
                </div>
                <div id="shopOrdersContainer" style="display:flex; flex-direction:column; gap:14px;">
                    <div style="text-align:center; padding:30px; color:#64748b;"><i class="fas fa-spinner fa-spin"></i> Loading customer orders...</div>
                </div>
            </div>
        `;

        try {
            const res = await window.apiFetch('/api/orders');
            const orders = res.ok ? await res.json() : [];
            const container = document.getElementById('shopOrdersContainer');
            if (!container) return;

            if (!orders || orders.length === 0) {
                container.innerHTML = `
                    <div style="text-align:center; padding:50px 20px; background:#fff; border-radius:12px; border:1px solid #e2e8f0;">
                        <i class="fas fa-box-open" style="font-size:48px; color:#cbd5e1; margin-bottom:12px;"></i>
                        <p style="font-size:1.1rem; font-weight:600; color:#334155;">No customer orders placed yet.</p>
                        <p style="font-size:0.9rem; color:#64748b; margin-top:4px;">When customers place orders from the Customer Portal, they will appear here in real-time!</p>
                    </div>
                `;
                return;
            }

            const esc = window.escapeHtml || (s => String(s || ''));
            container.innerHTML = orders.map(ord => {
                const dateStr = ord.createdAt ? new Date(ord.createdAt).toLocaleString() : 'Recent';
                const items = ord.items || [];
                const itemsList = items.map(i => `<li style="margin-bottom:3px;">${esc(i.name)} × <strong>${Number(i.quantity) || 0}</strong> (₹${Number(i.price) || 0}) = ₹${((Number(i.price) || 0) * (Number(i.quantity) || 0)).toFixed(2)}</li>`).join('');
                
                let badgeStyle = 'background:#e0f2fe; color:#0369a1;';
                if (ord.status === 'confirmed') badgeStyle = 'background:#fef3c7; color:#b45309;';
                if (ord.status === 'out_for_delivery') badgeStyle = 'background:#ede9fe; color:#6d28d9;';
                if (ord.status === 'delivered') badgeStyle = 'background:#dcfce7; color:#15803d;';
                if (ord.status === 'cancelled') badgeStyle = 'background:#fee2e2; color:#b91c1c;';

                return `
                    <div class="card" style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:18px; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #f1f5f9; padding-bottom:10px; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
                            <div>
                                <strong style="font-size:1.1rem; color:#2e8b57;">${esc(ord.orderNo)}</strong>
                                <span style="font-size:0.85rem; color:#64748b; margin-left:8px;">${esc(dateStr)}</span>
                            </div>
                            <div style="display:flex; align-items:center; gap:8px;">
                                <span style="padding:4px 10px; border-radius:20px; font-size:0.8rem; font-weight:700; ${badgeStyle}">
                                    ${esc((ord.status || 'placed').toUpperCase().replace(/_/g, ' '))}
                                </span>
                                <span style="padding:4px 8px; border-radius:8px; font-size:0.8rem; background:#f1f5f9; font-weight:600;">
                                    ${esc((ord.paymentMethod || 'cash').toUpperCase())} (${esc(ord.paymentStatus || 'pending')})
                                </span>
                            </div>
                        </div>

                        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap:12px; margin-bottom:14px; font-size:0.92rem;">
                            <div>
                                <div><strong>Customer:</strong> ${esc(ord.customerName)}</div>
                                <div><strong>Phone:</strong> ${esc(ord.customerPhone || 'N/A')}</div>
                                <div><strong>Type:</strong> ${ord.deliveryType === 'delivery' ? '🛵 Home Delivery' : '🏪 In-Store Pickup'}</div>
                            </div>
                            <div>
                                <div><strong>Address:</strong> ${esc(ord.deliveryAddress || 'N/A')}</div>
                                ${ord.notes ? `<div><strong>Notes:</strong> <em>${esc(ord.notes)}</em></div>` : ''}
                            </div>
                        </div>

                        <div style="background:#f8fafc; padding:10px 14px; border-radius:8px; margin-bottom:14px; font-size:0.9rem;">
                            <div style="font-weight:700; margin-bottom:6px; color:#334155;">Ordered Items:</div>
                            <ul style="padding-left:18px; color:#475569;">${itemsList}</ul>
                            <div style="text-align:right; font-size:1.05rem; font-weight:800; color:#2e8b57; margin-top:6px;">
                                Grand Total: ₹${Number(ord.totalAmount || 0).toFixed(2)}
                            </div>
                        </div>

                        <div style="display:flex; gap:8px; justify-content:flex-end; flex-wrap:wrap;">
                            ${ord.status === 'placed' ? `
                                <button class="btn primary" onclick="navManager.updateOrderStatus(${Number(ord.id)}, 'confirmed')" style="font-size:0.85rem; padding:6px 12px;">
                                    <i class="fas fa-check"></i> Accept & Confirm
                                </button>
                            ` : ''}
                            ${ord.status === 'confirmed' ? `
                                <button class="btn primary" onclick="navManager.updateOrderStatus(${Number(ord.id)}, 'out_for_delivery')" style="font-size:0.85rem; padding:6px 12px; background:#6d28d9; border-color:#6d28d9;">
                                    <i class="fas fa-shipping-fast"></i> Mark Out for Delivery
                                </button>
                            ` : ''}
                            ${ord.status === 'out_for_delivery' || (ord.deliveryType === 'pickup' && ord.status === 'confirmed') ? `
                                <button class="btn primary" onclick="navManager.updateOrderStatus(${Number(ord.id)}, 'delivered', 'paid')" style="font-size:0.85rem; padding:6px 12px; background:#16a34a; border-color:#16a34a;">
                                    <i class="fas fa-check-double"></i> Mark Delivered & Paid
                                </button>
                            ` : ''}
                            ${ord.status !== 'cancelled' && ord.status !== 'delivered' ? `
                                <button class="btn cancel" onclick="navManager.updateOrderStatus(${Number(ord.id)}, 'cancelled')" style="font-size:0.85rem; padding:6px 12px;">
                                    Cancel
                                </button>
                            ` : ''}
                        </div>
                    </div>
                `;
            }).join('');
        } catch (err) {
            console.error('Error in showCustomerOrders:', err);
        }
    }

    async updateOrderStatus(orderId, status, paymentStatus) {
        try {
            const body = { status };
            if (paymentStatus) body.paymentStatus = paymentStatus;
            const res = await window.apiFetch(`/api/orders/${orderId}/status`, {
                method: 'PATCH',
                body: JSON.stringify(body)
            });
            if (res.ok) {
                this.showCustomerOrders();
            } else {
                const data = await res.json().catch(() => ({}));
                alert(data.error || 'Could not update order status.');
            }
        } catch (err) {
            console.error(err);
            alert('Network error while updating order status.');
        }
    }

    showSettings() {
        const content = document.getElementById('content');
        if (!content) return;
        const currentLang = (localStorage.getItem('appLanguage')||'en');
        const currentThreshold = this.getLowStockThreshold();
        const isOwner = localStorage.getItem('userRole') !== 'cashier';
        const isOpen = localStorage.getItem('storeIsOpen') !== 'false';
        const openHours = localStorage.getItem('storeOpenHours') || '7:00 AM - 10:00 PM';
        const esc = window.escapeHtml || (s => String(s || ''));

        content.innerHTML = `
            <div class="settings">
                <h2>Settings</h2>

                ${isOwner ? `
                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-store setting-icon"></i><label>Store Status &amp; Hours</label></div>
                    <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
                        <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-weight:600;">
                            <input type="checkbox" id="settingStoreOpen" ${isOpen ? 'checked' : ''} />
                            <span id="storeStatusText">${isOpen ? 'Store is OPEN for Customer Orders' : 'Store is CLOSED'}</span>
                        </label>
                        <input type="text" id="settingOpenHours" value="${esc(openHours)}" placeholder="e.g. 7:00 AM - 10:00 PM" style="padding:8px 10px; border:1px solid #cbd5e1; border-radius:8px; max-width:220px;" />
                        <button type="button" id="btnSaveStoreStatus" class="btn primary" style="padding:8px 14px;">Save Store Status</button>
                    </div>
                </div>
                ` : ''}

                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-language setting-icon"></i><label>Language</label></div>
                    <select id="settingLanguage">
                        <option value="en" ${ currentLang==='en'?'selected':''}>English</option>
                        <option value="hi" ${ currentLang==='hi'?'selected':''}>हिंदी</option>
                        <option value="mr" ${ currentLang==='mr'?'selected':''}>मराठी</option>
                    </select>
                </div>

                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-exclamation-triangle setting-icon"></i><label>Low Stock Threshold</label></div>
                    <input id="settingLowStock" type="number" min="0" step="1" value="${currentThreshold}" />
                </div>

                ${isOwner ? `
                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-users-cog setting-icon"></i><label>Staff / Cashier Accounts</label></div>
                    <p class="muted" style="font-size:12px; margin:0 0 8px 0;">Cashiers can make bills and manage orders, without viewing profit margins or deleting inventory.</p>
                    <form id="addStaffForm" style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
                        <input type="text" id="staffName" placeholder="Cashier Name" required style="padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;" />
                        <input type="text" id="staffUser" placeholder="Username" required style="padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;" />
                        <input type="email" id="staffEmail" placeholder="Email" required style="padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;" />
                        <input type="password" id="staffPass" placeholder="Password (6+ chars)" required minlength="6" style="padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;" />
                        <button type="submit" class="btn primary" style="padding:7px 14px;"><i class="fas fa-user-plus"></i> Add Cashier</button>
                    </form>
                    <div id="staffList" style="display:grid; gap:6px;"><div class="muted" style="font-size:12px;">Loading staff...</div></div>
                </div>

                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-server setting-icon"></i><label>SQLite Server Database Backups</label></div>
                    <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
                        <button type="button" id="btnCreateDbBackup" class="btn primary" style="padding:8px 14px;"><i class="fas fa-hdd"></i> Create Backup Now</button>
                        <button id="btnExportData" class="btn-secondary"><i class="fas fa-file-export"></i> Export JSON</button>
                        <label class="btn-secondary" for="importFile" style="cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
                            <i class="fas fa-file-import"></i> Import JSON
                        </label>
                        <input id="importFile" type="file" accept="application/json" style="display:none;" />
                    </div>
                    <div id="dbBackupsList" style="display:grid; gap:6px;"></div>
                </div>
                ` : ''}

                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-rotate-left setting-icon"></i><label>Reset</label></div>
                    <button class="btn-warning" id="btnResetData"><i class="fas fa-rotate-left"></i> Reset Demo Data</button>
                </div>

                <div class="setting-item">
                    <div class="setting-label"><i class="fas fa-right-from-bracket setting-icon"></i><label>Logout</label></div>
                    <button class="btn-warning" onclick="navManager.logout()"><i class="fas fa-right-from-bracket"></i> Logout</button>
                </div>
            </div>
        `;

        // Store open/closed status handler
        document.getElementById('btnSaveStoreStatus')?.addEventListener('click', async () => {
            const openFlag = Boolean(document.getElementById('settingStoreOpen')?.checked);
            const hours = (document.getElementById('settingOpenHours')?.value || '').trim() || '7:00 AM - 10:00 PM';
            const res = await window.apiFetch('/api/auth/profile', {
                method: 'PUT',
                body: JSON.stringify({ isOpen: openFlag, openHours: hours })
            });
            if (res.ok) {
                localStorage.setItem('storeIsOpen', openFlag ? 'true' : 'false');
                localStorage.setItem('storeOpenHours', hours);
                const lbl = document.getElementById('storeStatusText');
                if (lbl) lbl.textContent = openFlag ? 'Store is OPEN for Customer Orders' : 'Store is CLOSED';
                alert('Store status updated!');
            }
        });

        if (isOwner) {
            // Load staff accounts
            const loadStaff = async () => {
                const listEl = document.getElementById('staffList');
                if (!listEl) return;
                const res = await window.apiFetch('/api/staff');
                if (!res.ok) return;
                const staff = await res.json();
                listEl.innerHTML = staff.length === 0
                    ? '<div class="muted" style="font-size:12px;">No cashier accounts created yet.</div>'
                    : staff.map(s => `<div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; font-size:13px;">
                        <span><strong>${esc(s.name)}</strong> (@${esc(s.username)}) • ${esc(s.email)}</span>
                        <button type="button" class="btn-delete" onclick="navManager.removeStaff(${Number(s.id)})" style="padding:4px 8px;"><i class="fas fa-trash"></i></button>
                    </div>`).join('');
            };
            loadStaff().catch(() => {});

            document.getElementById('addStaffForm')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const res = await window.apiFetch('/api/staff', {
                    method: 'POST',
                    body: JSON.stringify({
                        name: document.getElementById('staffName')?.value.trim(),
                        username: document.getElementById('staffUser')?.value.trim(),
                        email: document.getElementById('staffEmail')?.value.trim(),
                        password: document.getElementById('staffPass')?.value
                    })
                });
                if (res.ok) {
                    e.target.reset();
                    loadStaff();
                } else {
                    const err = await res.json().catch(() => ({}));
                    alert(err.error || 'Could not add cashier');
                }
            });

            // Load SQLite backups
            const loadBackups = async () => {
                const bEl = document.getElementById('dbBackupsList');
                if (!bEl) return;
                const res = await window.apiFetch('/api/admin/backups');
                if (!res.ok) return;
                const files = await res.json();
                bEl.innerHTML = files.slice(0, 5).map(b => `
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; font-size:12px;">
                        <span>${esc(b.fileName)} (${(b.sizeBytes / 1024).toFixed(1)} KB)</span>
                        <a href="/api/admin/backups/${encodeURIComponent(b.fileName)}" class="btn-secondary" style="padding:3px 8px; text-decoration:none;"><i class="fas fa-download"></i> Download</a>
                    </div>
                `).join('');
            };
            loadBackups().catch(() => {});

            document.getElementById('btnCreateDbBackup')?.addEventListener('click', async () => {
                const res = await window.apiFetch('/api/admin/backups', { method: 'POST' });
                if (res.ok) {
                    await loadBackups();
                    alert('Database snapshot created successfully!');
                }
            });
        }

        // Wire up settings controls
        document.getElementById('settingLanguage')?.addEventListener('change', (e) => {
            const val = e.target.value;
            localStorage.setItem('appLanguage', val);
            location.reload();
        });

        document.getElementById('settingLowStock')?.addEventListener('change', (e) => {
            const n = parseInt(e.target.value, 10);
            const safe = Number.isFinite(n) && n >= 0 ? n : 5;
            localStorage.setItem('lowStockThreshold', String(safe));
            // Refresh UI components that use this threshold
            if (this.currentPage === 'inventory') this.showInventory();
            this.updateDashboard();
        });

        document.getElementById('btnExportData')?.addEventListener('click', () => {
            const data = {
                products: window.dataManager.getProducts(),
                sales: window.dataManager.getSales(),
                customers: window.dataManager.getCustomers()
            };
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `dailydukaan-backup-${new Date().toISOString().slice(0,10)}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        });

        document.getElementById('importFile')?.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const text = await file.text();
                const json = JSON.parse(text);
                if (!json || typeof json !== 'object') throw new Error('Invalid file');
                if (Array.isArray(json.products)) window.dataManager.saveProducts(json.products);
                if (Array.isArray(json.sales)) localStorage.setItem('sales', JSON.stringify(json.sales));
                if (Array.isArray(json.customers)) localStorage.setItem('customers', JSON.stringify(json.customers));
                alert('Data imported successfully');
                // Refresh affected views
                if (this.currentPage === 'inventory') this.showInventory();
                this.updateDashboard();
            } catch (err) {
                console.error(err);
                alert('Failed to import data. Please select a valid backup JSON.');
            } finally {
                e.target.value = '';
            }
        });

        document.getElementById('btnResetData')?.addEventListener('click', () => {
            if (!confirm('This will clear your current data and reload demo data. Continue?')) return;
            // Clear keys so DataManager will reinitialize on reload
            localStorage.removeItem('products');
            localStorage.removeItem('sales');
            localStorage.removeItem('customers');
            location.reload();
        });
    }

    updateActiveNavigation(page) {
        // Remove active class from all nav items
        document.querySelectorAll('.nav-item, .footer-item').forEach(item => {
            item.classList.remove('active');
        });
        
        // Add active class to current page
        const activeItems = document.querySelectorAll(`[onclick*="${page}"]`);
        activeItems.forEach(item => {
            item.classList.add('active');
        });
    }

    applyTranslations() {
        const userLang = localStorage.getItem("appLanguage") || "en";
        // Header/footer are managed in dashboard.html on first load; keep placeholder here
    }

    // THEME
    applyTheme() {
        const pref = localStorage.getItem('appTheme') || 'system';
        const body = document.body;
        body.classList.remove('theme-light', 'theme-dark');
        if (pref === 'light') body.classList.add('theme-light');
        else if (pref === 'dark') body.classList.add('theme-dark');
        else {
            // system preference
            const isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
            body.classList.add(isDark ? 'theme-dark' : 'theme-light');
        }
    }

    // SETTINGS HELPERS
    getLowStockThreshold() {
        const v = parseInt(localStorage.getItem('lowStockThreshold') || '5', 10);
        return Number.isFinite(v) && v >= 0 ? v : 5;
    }

    // TRANSLATION HELPERS (neutralized to English labels)
    t(key) {
        const en = {
            analyticsTitle: 'Analytics Dashboard',
            today: 'Today',
            thisWeek: 'This Week',
            thisMonth: 'This Month',
            thisYear: 'This Year',
            revenueLabel: 'Today Revenue',
            profitLabel: 'Profit',
            salesCountLabel: 'Today Sales Count',
            avgSaleLabel: 'Avg. Sale',
            paidLabel: 'Paid',
            pendingLabel: 'Pending',
            topSellingProducts: 'Top Selling Products',
            lowStockAlert: 'Today Low Stock Alert',
            inventory: 'Today Inventory',
            inventoryManagement: 'Inventory Management',
            addProductBtn: 'Add Product',
            addProducts: 'Add Products',
            searchPlaceholder: 'Search products...',
            allCategories: 'All Categories',
            image: 'Image',
            nameLabel: 'Name',
            category: 'Category',
            stock: 'Stock',
            costPrice: 'Cost Price',
            sellingPrice: 'Selling Price',
            profit: 'Profit',
            actions: 'Actions',
            edit: 'Edit',
            delete: 'Delete',
            home: 'Home',
            todaysPaid: "Today's Paid",
            todaysPending: "Today's Pending (Pay Later)",
            createBill: 'Create Bill',
            customerNamePH: 'Customer Name (Optional)',
            customerPhonePH: 'Phone Number (Optional)',
            productName: 'Item',
            quantity: 'Qty',
            price: 'Price',
            total: 'Total',
            subtotal: 'Subtotal',
            tax: 'Tax',
            clearBtn: 'Clear',
            processBillBtn: 'Process Bill',
            payLaterBtn: 'Pay Later',
            billLabel: 'Bill #',
            dateLabel: 'Date:',
            customerLabel: 'Customer:',
            phoneLabel2: 'Phone:',
            item: 'Item',
            qty: 'Qty',
            priceLabel: 'Price',
            grandTotal: 'Grand Total',
            payLaterCustomers: 'Pay Later Customers',
            paidHistoryBtn: 'Paid History',
            customerNameLabel: 'Name',
            phoneLabel: 'Phone',
            pendingAmountLabel: 'Pending Amount',
            addPayLaterBtn: 'Add Pay Later',
            noPendingCustomers: 'No pending customers',
            noData: 'No data',
            allGood: 'All good',
        };
        return en[key] ?? key;
    }

    async logout() {
        try { await window.apiFetch('/api/auth/logout', { method: 'POST' }); } catch (_) {}
        localStorage.removeItem("auth_token");
        localStorage.removeItem("userLoggedIn");
        localStorage.removeItem("userRole");
        localStorage.removeItem("username");
        localStorage.removeItem("userEmail");
        window.location.href = "index.html";
    }

    // Billing functionality
    initializeBilling() {
        this.billItems = [];
        this.updateBillDisplay();
        this.renderHeldBills();
        this.setBillAlert('');
    }

    addToBill(productId) {
        const product = window.dataManager.getProducts().find(p => p.id === productId);
        if (!product || product.stock <= 0) { this.setBillAlert(`${product ? product.name : 'Item'} is out of stock.`); return; }

        const existingItem = this.billItems.find(item => item.productId === productId);
        if (existingItem) {
            existingItem.quantity = Number((existingItem.quantity + 1).toFixed(3));
            existingItem.total = Number((existingItem.quantity * existingItem.price).toFixed(2));
            this.setBillAlert('');
        } else {
            this.billItems.push({
                productId: productId,
                name: product.name,
                unit: product.unit || 'pcs',
                hsnCode: product.hsnCode || '',
                taxRate: Number(product.taxRate) || 0,
                price: product.sellingPrice,
                quantity: 1,
                total: product.sellingPrice
            });
            this.setBillAlert('');
        }
        
        this.updateBillDisplay();
    }

    updateBillDisplay() {
        const tbody = document.getElementById('billItemsBody');
        if (!tbody) return;
        const esc = window.escapeHtml || (s => String(s || ''));

        tbody.innerHTML = this.billItems.map(item => {
            const isFractional = ['kg', 'g', 'L', 'ml'].includes(item.unit);
            const stepVal = isFractional ? '0.25' : '1';
            return `
            <tr>
                <td>${esc(item.name)} <small style="color:#64748b;">(${esc(item.unit || 'pcs')})</small></td>
                <td>
                    <div style="display:flex; align-items:center; gap:4px;">
                        <button type="button" onclick="navManager.stepBillQty(${Number(item.productId)}, -${isFractional ? 0.5 : 1})" style="padding:2px 7px; border-radius:4px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155;">-</button>
                        <input type="number" step="${stepVal}" min="0" value="${Number(item.quantity) || 0}" style="width:54px; text-align:center;"
                               oninput="navManager.updateBillItemQuantity(${Number(item.productId)}, this)">
                        <button type="button" onclick="navManager.stepBillQty(${Number(item.productId)}, ${isFractional ? 0.5 : 1})" style="padding:2px 7px; border-radius:4px; border:1px solid #cbd5e1; background:#f8fafc; color:#334155;">+</button>
                    </div>
                </td>
                <td>₹${Number(item.price) || 0}</td>
                <td>₹${(Number(item.total) || 0).toFixed(2)}</td>
                <td>
                    <button onclick="navManager.removeBillItem(${Number(item.productId)})" class="btn-remove">
                        <i class="fas fa-times"></i>
                    </button>
                </td>
            </tr>
        `;
        }).join('');

        this.recalcBillTotals();
    }

    recalcBillTotals() {
        const subtotal = this.billItems.reduce((sum, item) => sum + ((Number(item.price) || 0) * (Number(item.quantity) || 0)), 0);
        const includeGst = Boolean(document.getElementById('billIncludeGst')?.checked);
        const totalTax = includeGst
            ? this.billItems.reduce((sum, item) => {
                const lineBase = (Number(item.price) || 0) * (Number(item.quantity) || 0);
                return sum + ((lineBase * (Number(item.taxRate) || 0)) / 100);
            }, 0)
            : 0;

        const gross = subtotal + totalTax;
        const discountInput = document.getElementById('billDiscount');
        const rawDiscount = Math.max(0, Number(discountInput?.value) || 0);
        const discount = Math.min(gross, rawDiscount);
        const total = Math.max(0, gross - discount);

        const subEl = document.getElementById('subtotal'); if (subEl) subEl.textContent = subtotal.toFixed(2);
        const taxEl = document.getElementById('tax'); if (taxEl) taxEl.textContent = totalTax.toFixed(2);
        const grandEl = document.getElementById('grandTotal'); if (grandEl) grandEl.textContent = total.toFixed(2);

        const cashInput = document.getElementById('cashTendered');
        const changeEl = document.getElementById('changeReturn');
        if (changeEl) {
            const cash = Number(cashInput?.value) || 0;
            changeEl.textContent = cash > total ? (cash - total).toFixed(2) : '0.00';
        }
    }

    stepBillQty(productId, delta) {
        const item = this.billItems.find(i => i.productId === productId);
        if (!item) return;
        const nextQty = Number((item.quantity + delta).toFixed(3));
        if (nextQty <= 0) {
            this.removeBillItem(productId);
            return;
        }
        item.quantity = nextQty;
        item.total = Number((item.quantity * item.price).toFixed(2));
        this.updateBillDisplay();
    }

    autoFillKhataPhone(nameVal) {
        const match = window.dataManager.getCustomers().find(c => c.name && c.name.toLowerCase() === String(nameVal || '').trim().toLowerCase());
        const phoneEl = document.getElementById('customerPhone');
        if (match && match.phone && phoneEl && !phoneEl.value) {
            phoneEl.value = match.phone;
        }
    }

    // Inline red message helper for Make Bill view
    setBillAlert(message) {
        const el = document.getElementById('billAlert');
        if (el) el.textContent = message || '';
    }

    updateBillItemQuantity(productId, elOrValue) {
        const item = this.billItems.find(item => item.productId === productId);
        if (!item) return;
        const el = (elOrValue && typeof elOrValue === 'object' && 'value' in elOrValue) ? elOrValue : null;
        const raw = el ? el.value : String(elOrValue ?? '');
        if (raw === '' || raw === null) { this.setBillAlert(''); return; }
        let desired = parseFloat(raw);
        if (!Number.isFinite(desired)) { this.setBillAlert(''); return; }
        if (desired < 0) { desired = 0; if (el) el.value = '0'; }
        // Update item without re-rendering the whole table to preserve focus/caret
        item.quantity = desired;
        item.total = Number((Math.max(0, item.quantity) * item.price).toFixed(2));
        this.recalcBillTotals();
        this.setBillAlert('');
    }

    removeBillItem(productId) {
        this.billItems = this.billItems.filter(item => item.productId !== productId);
        this.updateBillDisplay();
    }

    clearBill() {
        this.billItems = [];
        const discEl = document.getElementById('billDiscount'); if (discEl) discEl.value = '0';
        const cashEl = document.getElementById('cashTendered'); if (cashEl) cashEl.value = '';
        this.updateBillDisplay();
        document.getElementById('customerName').value = '';
        document.getElementById('customerPhone').value = '';
        this.setBillAlert('');
    }

    processBill() {
        if (this.billItems.length === 0) {
            this.setBillAlert('Please add items to the bill.');
            return;
        }

        const products = window.dataManager.getProducts();
        for (const it of this.billItems) {
            const p = products.find(pp => pp.id === it.productId);
            const qty = parseFloat(it.quantity);
            if (!p) { this.setBillAlert('One or more items are no longer available.'); return; }
            if (!Number.isFinite(qty) || qty <= 0) { this.setBillAlert(`Quantity for ${it.name} must be greater than 0.`); return; }
            if (qty > p.stock) { this.setBillAlert(`Only ${p.stock} in stock for ${it.name}.`); return; }
        }

        const customerName = (document.getElementById('customerName')?.value || '').trim();
        const customerPhone = (document.getElementById('customerPhone')?.value || '').trim();
        const includeGst = Boolean(document.getElementById('billIncludeGst')?.checked);
        const subtotal = this.billItems.reduce((sum, item) => sum + ((Number(item.price) || 0) * (Number(item.quantity) || 0)), 0);
        const totalTax = includeGst
            ? this.billItems.reduce((sum, item) => sum + (((Number(item.price) || 0) * (Number(item.quantity) || 0) * (Number(item.taxRate) || 0)) / 100), 0)
            : 0;
        const gross = subtotal + totalTax;
        const rawDiscount = Math.max(0, Number(document.getElementById('billDiscount')?.value) || 0);
        const discountAmount = Math.min(gross, rawDiscount);
        const total = Math.max(0, Number((gross - discountAmount).toFixed(2)));
        const billNo = this.generateBillNumber();

        const sale = {
            customerName: customerName || 'Walk-in Customer',
            customerPhone: customerPhone || '',
            items: this.billItems.map(i => ({ ...i })),
            includeGst,
            totalTax: Number(totalTax.toFixed(2)),
            discountAmount,
            total: total,
            paymentStatus: 'paid',
            billNo
        };

        this.openPaymentModal(sale);
    }

    payLater() {
        if (this.billItems.length === 0) {
            this.setBillAlert('Please add items to the bill before selecting Pay Later.');
            return;
        }

        // Validate quantities only at processing time
        const products = window.dataManager.getProducts();
        for (const it of this.billItems) {
            const p = products.find(pp => pp.id === it.productId);
            const qty = parseInt(it.quantity, 10);
            if (!p) { this.setBillAlert('One or more items are no longer available.'); return; }
            if (!Number.isFinite(qty) || qty < 1) { this.setBillAlert(`Quantity for ${it.name} must be at least 1.`); return; }
            if (qty > p.stock) { this.setBillAlert(`Only ${p.stock} in stock for ${it.name}.`); return; }
        }

        const customerName = document.getElementById('customerName').value;
        const customerPhone = document.getElementById('customerPhone').value;

        if (!customerName || !customerPhone) {
            this.setBillAlert('Customer name and phone are required for Pay Later.');
            return;
        }

        const total = this.billItems.reduce((sum, item) => sum + item.total, 0);

        const sale = {
            customerName: customerName,
            customerPhone: customerPhone,
            items: this.billItems,
            total: total,
            paymentStatus: 'pending'
        };

        window.dataManager.addSale(sale);
        
        // Add to customer list
        const existingCustomer = window.dataManager.getCustomers()
            .find(c => c.phone === customerPhone);
        
        if (existingCustomer) {
            window.dataManager.updateCustomerBalance(existingCustomer.id, total);
        } else {
            window.dataManager.addCustomer({
                name: customerName,
                phone: customerPhone,
                pendingAmount: total
            });
        }
        this.updateDashboard();
        this.searchBillingProducts();
        this.setBillAlert('');
        this.clearBill();
    }
}

// Add: manual pay later customer handler
NavigationManager.prototype.saveManualPayLaterCustomer = function() {
    const nameEl = document.getElementById('plName');
    const phoneEl = document.getElementById('plPhone');
    const amountEl = document.getElementById('plAmount');
    const name = (nameEl?.value || '').trim();
    const phone = (phoneEl?.value || '').trim();
    const amount = parseFloat(amountEl?.value || '0');
    const alertEl = document.getElementById('plAlert');

    if (alertEl) alertEl.textContent = '';
    if (!name || !phone) { if (alertEl) alertEl.textContent = 'Please enter customer name and phone.'; return; }
    if (!Number.isFinite(amount) || amount <= 0) { if (alertEl) alertEl.textContent = 'Please enter a valid amount greater than 0.'; return; }

    // Increase only when BOTH name and phone match
    const existing = window.dataManager.getCustomers().find(c => (c.phone === phone && (c.name||'').trim().toLowerCase() === name.toLowerCase()));
    if (existing) {
        window.dataManager.updateCustomerBalance(existing.id, amount);
    } else {
        window.dataManager.addCustomer({ name, phone, pendingAmount: amount });
    }

    // Clear inputs and error
    if (alertEl) alertEl.textContent = '';
    if (nameEl) nameEl.value = '';
    if (phoneEl) phoneEl.value = '';
    if (amountEl) amountEl.value = '';
    // Refresh list view
    this.showPayLaterList();
};

// Ensure the Pay Later Edit modal exists in DOM
NavigationManager.prototype.ensurePayLaterEditModal = function() {
    if (document.getElementById('plEditModal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'plEditModal';
    wrap.className = 'modal';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.display = 'none';
    wrap.innerHTML = `
      <div class="modal-content" style="max-width:520px;">
        <button id="btnClosePlEdit" aria-label="Close" title="Close" style="position:absolute; right:10px; top:10px; background:none; border:none; font-size:20px; cursor:pointer;">×</button>
        <h2>Edit Pay Later</h2>
        <div class="paylater-inputs" style="margin-top:10px;">
          <div class="pl-field" style="flex:1 1 240px; min-width:220px;">
            <label for="plEditName" class="pl-label">Customer Name</label>
            <input type="text" id="plEditName" class="pl-input" placeholder="Enter name" />
          </div>
          <div class="pl-field" style="flex:1 1 200px; min-width:180px;">
            <label for="plEditPhone" class="pl-label">Phone</label>
            <input type="tel" id="plEditPhone" class="pl-input" placeholder="Enter phone" />
          </div>
          <div class="pl-field" style="flex:0 0 180px; min-width:150px;">
            <label for="plEditAmount" class="pl-label">Pending Amount (₹)</label>
            <input type="number" id="plEditAmount" class="pl-input" min="0" step="0.01" placeholder="0.00" />
          </div>
        </div>
        <div id="plEditError" class="muted" style="color:#c62828; font-size:12px; min-height:16px; margin-top:6px;"></div>
        <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:12px;">
          <button id="btnCancelPlEdit" class="btn">Cancel</button>
          <button id="btnSavePlEdit" class="btn primary">Save</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.classList.remove('show'); wrap.style.display = 'none'; document.body.classList.remove('modal-open'); };
    document.getElementById('btnClosePlEdit').addEventListener('click', close);
    document.getElementById('btnCancelPlEdit').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.getElementById('btnSavePlEdit').addEventListener('click', () => {
        const idStr = wrap.getAttribute('data-id');
        const id = parseInt(idStr || '0', 10);
        if (!id) return close();
        const name = (document.getElementById('plEditName')?.value || '').trim();
        const phone = (document.getElementById('plEditPhone')?.value || '').trim();
        const amountStr = document.getElementById('plEditAmount')?.value || '0';
        const amount = parseFloat(amountStr);
        const err = document.getElementById('plEditError');
        if (err) err.textContent = '';
        if (!name || !phone) { if (err) err.textContent = 'Please enter name and phone.'; return; }
        if (!Number.isFinite(amount) || amount < 0) { if (err) err.textContent = 'Enter a valid non-negative amount.'; return; }
        window.dataManager.updateCustomer(id, { name, phone });
        window.dataManager.setCustomerPendingAmount(id, amount);
        close();
        navManager.showPayLaterList();
    });
};

// Edit Pay Later amount (set new amount)
NavigationManager.prototype.editPayLaterCustomer = function(id) {
    const customers = window.dataManager.getPayLaterCustomers();
    const c = customers.find(x => x.id === id);
    if (!c) return;
    this.ensurePayLaterEditModal();
    // Prefill fields
    const modal = document.getElementById('plEditModal');
    if (!modal) return;
    modal.setAttribute('data-id', String(id));
    const n = document.getElementById('plEditName');
    const p = document.getElementById('plEditPhone');
    const a = document.getElementById('plEditAmount');
    if (n) n.value = c.name || '';
    if (p) p.value = c.phone || '';
    if (a) a.value = Number(c.pendingAmount||0);
    modal.classList.add('show');
    modal.style.display = 'block';
    document.body.classList.add('modal-open');
    // Force-center via inline styles in case any CSS conflicts exist
    const content = modal.querySelector('.modal-content');
    if (content) {
      content.style.position = 'fixed';
      content.style.top = '50%';
      content.style.left = '50%';
      content.style.transform = 'translate(-50%, -50%)';
      content.style.maxHeight = 'none';
      content.style.overflow = 'visible';
    }
    // Recenter on resize while open
    const onResize = () => {
      if (!modal.classList.contains('show')) { window.removeEventListener('resize', onResize); return; }
      if (content) content.style.transform = 'translate(-50%, -50%)';
    };
    window.addEventListener('resize', onResize);
};

// Delete Pay Later entry (e.g., fully settled or remove)
NavigationManager.prototype.deletePayLaterCustomer = function(id) {
    const customers = window.dataManager.getPayLaterCustomers();
    const c = customers.find(x => x.id === id);
    if (!c) return;
    if (!confirm(`Remove ${c.name} (${c.phone}) from Pay Later list?`)) return;
    window.dataManager.deleteCustomer(id);
    this.showPayLaterList();
};

// Mark a Pay Later entry as paid (record settlement and reduce pending)
NavigationManager.prototype.markPayLaterAsPaid = function(id) {
    // Open custom settlement modal instead of using prompt()
    this.openSettlementModal(id);
};

// Ensure Settlement Modal exists (for entering received amount)
NavigationManager.prototype.ensureSettlementModal = function() {
    if (document.getElementById('settlementModal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'settlementModal';
    wrap.className = 'modal';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.display = 'none';
    wrap.innerHTML = `
      <div class="modal-content" style="max-width:480px;">
        <button id="btnCloseSettlement" aria-label="Close" title="Close" style="position:absolute; right:10px; top:10px; background:none; border:none; font-size:20px; cursor:pointer;">×</button>
        <h2>Record Payment</h2>
        <div style="display:grid; gap:10px; margin-top:10px;">
          <div>
            <label class="pl-label">Customer</label>
            <div id="settlementCustomer" class="muted"></div>
          </div>
          <div>
            <label for="settlementAmountInput" class="pl-label">Amount Received (₹)</label>
            <input type="number" id="settlementAmountInput" class="pl-input" min="0" step="0.01" placeholder="0.00" />
            <div id="settlementError" class="muted" style="color:#c62828; font-size:12px; min-height:16px;"></div>
          </div>
        </div>
        <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:12px;">
          <button id="btnCancelSettlement" class="btn">Cancel</button>
          <button id="btnSaveSettlement" class="btn primary">Save</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.classList.remove('show'); wrap.style.display = 'none'; document.body.classList.remove('modal-open'); };
    document.getElementById('btnCloseSettlement').addEventListener('click', close);
    document.getElementById('btnCancelSettlement').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.getElementById('btnSaveSettlement').addEventListener('click', () => {
        const idStr = wrap.getAttribute('data-id');
        const id = parseInt(idStr || '0', 10);
        if (!id) return close();
        const allCustomers = window.dataManager.getCustomers();
        const customer = allCustomers.find(x => x.id === id);
        if (!customer) return close();
        const currentPending = Number(customer.pendingAmount) || 0;
        const inputEl = document.getElementById('settlementAmountInput');
        const errEl = document.getElementById('settlementError');
        const amount = parseFloat(inputEl?.value || '0');
        if (!Number.isFinite(amount) || amount <= 0) { if (errEl) errEl.textContent = 'Enter a valid amount > 0.'; return; }
        if (amount > currentPending) { if (errEl) errEl.textContent = `Amount cannot exceed pending (₹${currentPending.toFixed(2)}).`; return; }
        if (errEl) errEl.textContent = '';
        const newPending = Math.max(0, currentPending - amount);
        window.dataManager.setCustomerPendingAmount(customer.id, newPending);
        if (typeof window.dataManager.addSettlement === 'function') {
            window.dataManager.addSettlement({
                customerId: customer.id,
                customerName: customer.name || '',
                customerPhone: customer.phone || '',
                amount
            });
        }
        // Refresh and close
        navManager.updateDashboard();
        navManager.showPayLaterList();
        close();
    });
};

// Open settlement modal for a specific customer
NavigationManager.prototype.openSettlementModal = function(id) {
    this.ensureSettlementModal();
    const wrap = document.getElementById('settlementModal');
    if (!wrap) return;
    const allCustomers = window.dataManager.getCustomers();
    const customer = allCustomers.find(x => x.id === id);
    if (!customer) return;
    wrap.setAttribute('data-id', String(id));
    const info = document.getElementById('settlementCustomer');
    const amountEl = document.getElementById('settlementAmountInput');
    const errEl = document.getElementById('settlementError');
    if (info) info.textContent = `${customer.name || '-'} • ${customer.phone || '-'} (Pending: ₹${Number(customer.pendingAmount||0).toFixed(2)})`;
    if (amountEl) amountEl.value = String(Number(customer.pendingAmount||0).toFixed(2));
    if (errEl) errEl.textContent = '';
    wrap.classList.add('show');
    wrap.style.display = 'flex';
    document.body.classList.add('modal-open');
};

// Ensure Paid History modal exists
NavigationManager.prototype.ensurePaidHistoryModal = function() {
    if (document.getElementById('paidHistoryModal')) return;
    const wrap = document.createElement('div');
    wrap.id = 'paidHistoryModal';
    wrap.className = 'modal';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.style.display = 'none';
    wrap.innerHTML = `
      <div class="modal-content" style="max-width:640px;">
        <button id="btnClosePaidHistory" aria-label="Close" title="Close" style="position:absolute; right:10px; top:10px; background:none; border:none; font-size:20px; cursor:pointer;">×</button>
        <h2>Pay Later - Paid History</h2>
        <div id="paidHistoryList" class="list" style="margin-top:10px; max-height:60vh; overflow:auto;"></div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.classList.remove('show'); wrap.style.display = 'none'; document.body.classList.remove('modal-open'); };
    document.getElementById('btnClosePaidHistory').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
};

// Open Paid History modal and populate with settlements
NavigationManager.prototype.openPaidHistoryModal = function() {
    this.ensurePaidHistoryModal();
    const modal = document.getElementById('paidHistoryModal');
    const listEl = document.getElementById('paidHistoryList');
    if (!modal || !listEl) return;
    const settlements = (typeof window.dataManager.getSettlements === 'function') ? window.dataManager.getSettlements() : [];
    if (!settlements.length) {
        listEl.innerHTML = '<div class="muted">No payments recorded yet.</div>';
    } else {
        // Map customer name in case it was missing, and sort by date desc
        const byDateDesc = [...settlements].sort((a,b) => new Date(b.date) - new Date(a.date));
        listEl.innerHTML = byDateDesc.map(s => {
            const d = s.date ? new Date(s.date).toLocaleString() : '-';
            const nm = s.customerName || '-';
            const ph = s.customerPhone || '-';
            const amt = Number(s.amount||0).toFixed(2);
            return `<div class="list-item"><span>${nm} • ${ph}<br><span class="muted">${d}</span></span><span>₹${amt}</span></div>`;
        }).join('');
    }
    modal.classList.add('show');
    modal.style.display = 'flex';
    document.body.classList.add('modal-open');
};

// ===== Billing Payment Flow Helpers =====
NavigationManager.prototype.openPaymentModal = function(sale) {
  const modal = document.getElementById('paymentModal');
  if (!modal) { this.finalizeSale(sale, { print: false }); return; }
  const btnClose = document.getElementById('btnClosePayment');
  const btnCash = document.getElementById('btnSelectCash');
  const btnOnline = document.getElementById('btnSelectOnline');
  const follow = document.getElementById('cashFollowup');
  const btnYes = document.getElementById('btnCashPrintYes');
  const btnNo = document.getElementById('btnCashPrintNo');
  const err = document.getElementById('paymentError');
  if (err) err.textContent = '';
  if (follow) follow.style.display = 'none';
  modal.classList.add('show');
  modal.setAttribute('aria-hidden','false');
  if (btnClose) btnClose.onclick = () => this.closePaymentModal();
  if (btnCash) btnCash.onclick = () => { if (follow) follow.style.display = 'block'; };
  if (btnYes) btnYes.onclick = () => { this.finalizeSale(sale, { print: true }); this.closePaymentModal(); };
  if (btnNo) btnNo.onclick = () => { this.finalizeSale(sale, { print: false }); this.closePaymentModal(); };
  if (btnOnline) btnOnline.onclick = () => {
    const upiId = (localStorage.getItem('userUpiId') || '').trim();
    if (!upiId) { if (err) err.textContent = 'No online method available. Please add your UPI ID in Profile.'; return; }
    if (err) err.textContent = '';
    this.openOnlinePaymentModal(sale);
  };
  const onBackdrop = (e) => { if (e.target === modal) this.closePaymentModal(); };
  modal.addEventListener('click', onBackdrop, { once: true });
};

NavigationManager.prototype.closePaymentModal = function() {
  const modal = document.getElementById('paymentModal');
  if (!modal) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden','true');
};

NavigationManager.prototype.openOnlinePaymentModal = function(sale) {
  const modal = document.getElementById('onlinePaymentModal');
  const img = document.getElementById('upiQrImg');
  const info = document.getElementById('upiInfo');
  const linkText = document.getElementById('upiLinkText');
  const paidStatus = document.getElementById('onlinePaidStatus');
  const paidIcon = document.getElementById('onlinePaidIcon');
  const btnClose = document.getElementById('btnCloseOnlinePay');
  const btnMarkPaid = document.getElementById('btnMarkPaid');
  const upiId = (localStorage.getItem('userUpiId') || '').trim();
  if (!modal || !img || !upiId) return;
  const upiLink = this.generateUpiLink({ upiId, amount: Number(sale.total||0), name: localStorage.getItem('userFullName')||'Shopkeeper', billNo: sale.billNo });
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(upiLink)}`;
  img.src = qrUrl;
  if (info) info.textContent = `Pay ₹${Number(sale.total||0).toFixed(2)} to ${upiId}`;
  if (linkText) linkText.textContent = upiLink;
  // Reset view: show QR, hide paid tick each time modal opens
  if (img) img.style.display = 'block';
  if (linkText) linkText.style.display = 'block';
  if (paidStatus) paidStatus.style.display = 'none';
  // Reset button to default state each open
  if (btnMarkPaid) {
    btnMarkPaid.textContent = 'Mark as Paid';
    btnMarkPaid.classList.add('primary');
    btnMarkPaid.classList.remove('btn'); // ensure correct styling if needed
  }
  modal.classList.add('show');
  modal.setAttribute('aria-hidden','false');
  if (btnClose) btnClose.onclick = () => this.closeOnlinePaymentModal();
  if (btnMarkPaid) btnMarkPaid.onclick = () => {
    // Replace QR with success tick and message
    if (img) img.style.display = 'none';
    if (linkText) linkText.style.display = 'none';
    if (paidStatus) paidStatus.style.display = 'block';
    if (paidIcon) { paidIcon.classList.remove('tick-animate'); void paidIcon.offsetWidth; paidIcon.classList.add('tick-animate'); }
    if (info) info.textContent = 'Payment received';
    // Change action button to Cancel
    if (btnMarkPaid) {
      btnMarkPaid.textContent = 'Cancel';
      btnMarkPaid.classList.remove('primary');
      btnMarkPaid.onclick = () => this.closeOnlinePaymentModal();
    }
    // Auto-generate bill and open preview
    this.finalizeSale(sale, { print: false });
    this.closePaymentModal();
    this.openBillPreviewModal(sale);
  };
  const onBackdrop = (e) => { if (e.target === modal) this.closeOnlinePaymentModal(); };
  modal.addEventListener('click', onBackdrop, { once: true });
};

NavigationManager.prototype.closeOnlinePaymentModal = function() {
  const modal = document.getElementById('onlinePaymentModal');
  if (!modal) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden','true');
};

NavigationManager.prototype.generateUpiLink = function({ upiId, amount, name, billNo }) {
  const params = new URLSearchParams();
  params.set('pa', upiId);
  params.set('pn', (name || 'Shopkeeper'));
  if (Number.isFinite(amount)) params.set('am', Number(amount).toFixed(2));
  params.set('cu', 'INR');
  if (billNo) params.set('tn', `Bill ${billNo}`);
  return `upi://pay?${params.toString()}`;
};

NavigationManager.prototype.finalizeSale = function(sale, { print } = { print: false }) {
  const record = {
    customerName: sale.customerName,
    customerPhone: sale.customerPhone,
    items: sale.items,
    includeGst: Boolean(sale.includeGst),
    totalTax: Number(sale.totalTax) || 0,
    discountAmount: Number(sale.discountAmount) || 0,
    total: sale.total,
    paymentStatus: 'paid',
    billNo: sale.billNo
  };
  window.dataManager.addSale(record);
  this.updateDashboard();
  this.searchBillingProducts();
  this.clearBill();
  if (print) this.openBillPreviewModal(record);
};

// ===== Staff Removal =====
NavigationManager.prototype.removeStaff = async function(id) {
  if (!confirm('Remove this cashier account?')) return;
  const res = await window.apiFetch(`/api/staff/${id}`, { method: 'DELETE' });
  if (res.ok) this.showSettings();
};

// ===== Hold & Resume Bills in POS =====
NavigationManager.prototype.holdCurrentBill = function() {
  if (!this.billItems || !this.billItems.length) {
    this.setBillAlert('Add items before holding a bill.');
    return;
  }
  const held = window.dataManager.getHeldBills();
  held.push({
    id: Date.now(),
    customerName: (document.getElementById('customerName')?.value || '').trim() || 'Customer #' + (held.length + 1),
    customerPhone: (document.getElementById('customerPhone')?.value || '').trim(),
    items: this.billItems.map(i => ({ ...i })),
    heldAt: new Date().toLocaleTimeString()
  });
  window.dataManager.saveHeldBills(held);
  this.clearBill();
  this.renderHeldBills();
};

NavigationManager.prototype.renderHeldBills = function() {
  const bar = document.getElementById('heldBillsBar');
  if (!bar) return;
  const esc = window.escapeHtml || (s => String(s || ''));
  const held = window.dataManager.getHeldBills();
  if (!held.length) { bar.innerHTML = ''; return; }
  bar.innerHTML = held.map(b => `
    <button type="button" onclick="navManager.resumeHeldBill(${b.id})" style="background:#fef3c7; color:#92400e; border:1px solid #fde68a; border-radius:20px; padding:4px 10px; font-size:12px; font-weight:600; cursor:pointer;">
      <i class="fas fa-play"></i> Resume: ${esc(b.customerName)} (${b.items.length} items)
    </button>
  `).join('');
};

NavigationManager.prototype.resumeHeldBill = function(holdId) {
  const held = window.dataManager.getHeldBills();
  const idx = held.findIndex(b => b.id === holdId);
  if (idx === -1) return;
  const bill = held[idx];
  held.splice(idx, 1);
  window.dataManager.saveHeldBills(held);
  this.billItems = bill.items || [];
  const nameEl = document.getElementById('customerName');
  const phoneEl = document.getElementById('customerPhone');
  if (nameEl) nameEl.value = bill.customerName || '';
  if (phoneEl) phoneEl.value = bill.customerPhone || '';
  this.updateBillDisplay();
  this.renderHeldBills();
};

// ===== POS Barcode Scanner (Hardware Enter + Camera BarcodeDetector) =====
NavigationManager.prototype.handleBillingBarcodeEnter = function(e) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const code = String(e.target.value || '').trim();
  if (!code) return;
  const match = window.dataManager.getProducts().find(p =>
    (p.sku && p.sku.toLowerCase() === code.toLowerCase()) ||
    p.name.toLowerCase() === code.toLowerCase()
  );
  if (match) {
    this.addToBill(match.id);
    e.target.value = '';
    this.searchBillingProducts();
  } else {
    this.setBillAlert(`No product found for barcode: ${code}`);
  }
};

NavigationManager.prototype.scanBarcodeForBill = async function() {
  if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
    try {
      const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'] });
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.7); z-index:3000; display:flex; align-items:center; justify-content:center; padding:16px;';
      overlay.innerHTML = `<div style="background:#fff; padding:16px; border-radius:14px; max-width:380px; width:100%; text-align:center;">
        <h3 style="margin-top:0;">Scan Product Barcode</h3>
        <video autoplay playsinline style="width:100%; border-radius:8px; background:#000;"></video>
        <p class="muted" style="font-size:12px;">Point camera at barcode...</p>
        <button type="button" class="btn cancel" id="btnCancelBcScan">Cancel</button>
      </div>`;
      document.body.appendChild(overlay);
      const vid = overlay.querySelector('video');
      vid.srcObject = stream;
      let stopped = false;
      const stop = () => {
        stopped = true;
        stream.getTracks().forEach(t => t.stop());
        overlay.remove();
      };
      overlay.querySelector('#btnCancelBcScan').onclick = stop;
      const tick = async () => {
        if (stopped) return;
        try {
          const codes = await detector.detect(vid);
          if (codes.length > 0) {
            const raw = codes[0].rawValue;
            stop();
            const match = window.dataManager.getProducts().find(p => p.sku && p.sku === raw);
            if (match) this.addToBill(match.id);
            else this.setBillAlert(`Scanned code ${raw} not matched in inventory.`);
            return;
          }
        } catch (_) {}
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return;
    } catch (_) {}
  }
  const manual = prompt('Enter or scan product Barcode / SKU:');
  if (manual && manual.trim()) {
    const match = window.dataManager.getProducts().find(p => p.sku && p.sku.toLowerCase() === manual.trim().toLowerCase());
    if (match) this.addToBill(match.id);
    else this.setBillAlert(`No product found for barcode: ${manual.trim()}`);
  }
};

// ===== Expiring Soon Modal =====
NavigationManager.prototype.openExpiringModal = function() {
  const esc = window.escapeHtml || (s => String(s || ''));
  const items = window.dataManager.getExpiringProducts(7);
  const existing = document.getElementById('expiringModal');
  if (existing) existing.remove();
  const modal = document.createElement('div');
  modal.id = 'expiringModal';
  modal.className = 'app-modal show';
  modal.innerHTML = `<div class="modal-content" style="max-width:540px;">
    <div class="modal-header"><h3><i class="fas fa-calendar-times" style="color:#d97706;"></i> Expiring Soon (≤ 7 Days)</h3><button type="button" class="btn-close" id="btnCloseExp">&times;</button></div>
    <div style="margin-top:12px; display:grid; gap:8px; max-height:60vh; overflow:auto;">
      ${items.length === 0 ? '<div class="muted">No products expiring within the next 7 days!</div>' : items.map(p => `
        <div class="list-item" style="background:#fffbeb; border-color:#fde68a;">
          <div><strong>${esc(p.name)}</strong><br><small class="muted">Batch: ${esc(p.batchNo || '-')} • Stock: ${p.stock} ${esc(p.unit || 'pcs')}</small></div>
          <span class="badge" style="background:#d97706;">Exp: ${esc(p.expiryDate)}</span>
        </div>
      `).join('')}
    </div>
  </div>`;
  document.body.appendChild(modal);
  modal.querySelector('#btnCloseExp').onclick = () => modal.remove();
  modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
};

// ===== Khata Ledger & WhatsApp Reminder =====
NavigationManager.prototype.openKhataLedgerModal = async function(customerId) {
  const esc = window.escapeHtml || (s => String(s || ''));
  const res = await window.apiFetch(`/api/customers/${customerId}/ledger`);
  if (!res.ok) { alert('Could not load customer statement.'); return; }
  const { customer, ledger } = await res.json();
  const old = document.getElementById('khataLedgerModal');
  if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'khataLedgerModal';
  modal.className = 'app-modal show';
  modal.innerHTML = `<div class="modal-content" style="max-width:580px;">
    <div class="modal-header"><h3><i class="fas fa-book"></i> Khata Statement: ${esc(customer.name)}</h3><button type="button" class="btn-close" id="btnCloseKl">&times;</button></div>
    <div style="margin:10px 0; padding:10px; background:#f8fafc; border-radius:8px; display:flex; justify-content:space-between;">
      <span>Phone: <strong>${esc(customer.phone || '-')}</strong></span>
      <span>Current Due: <strong style="color:#d97706;">₹${Number(customer.pendingAmount || 0).toFixed(2)}</strong></span>
    </div>
    <div style="max-height:55vh; overflow:auto; display:grid; gap:6px;">
      ${ledger.length === 0 ? '<div class="muted">No transaction history recorded yet.</div>' : ledger.map(entry => `
        <div style="display:flex; justify-content:space-between; padding:8px 10px; border:1px solid #e2e8f0; border-radius:8px; background:#fff;">
          <div><strong>${entry.type === 'repayment' ? '✅ Payment Received' : '🧾 Credit Purchase'}</strong> (${esc(entry.refNo)})<br><small class="muted">${esc(new Date(entry.date).toLocaleString())}</small></div>
          <strong style="color:${entry.type === 'repayment' ? '#16a34a' : '#dc2626'};">${entry.type === 'repayment' ? '-' : '+'}₹${Number(entry.amount || 0).toFixed(2)}</strong>
        </div>
      `).join('')}
    </div>
  </div>`;
  document.body.appendChild(modal);
  modal.querySelector('#btnCloseKl').onclick = () => modal.remove();
  modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
};

NavigationManager.prototype.sendWhatsAppKhataReminder = function(customerId) {
  const cust = window.dataManager.getCustomers().find(c => c.id === customerId);
  if (!cust) return;
  const storeName = localStorage.getItem('storeName') || 'DailyDukaan';
  const upiId = localStorage.getItem('userUpiId') || '';
  const due = Number(cust.pendingAmount || 0).toFixed(2);
  const upiNote = upiId ? `\nPay via UPI: ${upiId}` : '';
  const msg = `Namaste ${cust.name},\nFriendly reminder from *${storeName}*: Your pending Khata balance is *₹${due}*.${upiNote}\nThank you!`;
  const phone = String(cust.phone || '').replace(/\D/g, '');
  const waPhone = phone.length === 10 ? `91${phone}` : phone;
  window.apiFetch('/api/notifications/send', {
    method: 'POST',
    body: JSON.stringify({ channel: 'whatsapp', recipient: waPhone, message: msg })
  }).catch(() => {});
  const url = waPhone ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank', 'noopener');
};

// ===== GSTR-1 CSV Export =====
NavigationManager.prototype.exportGstr1CSV = function() {
  const sales = window.dataManager.getSales();
  if (!sales.length) { alert('No sales recorded yet.'); return; }
  let csv = 'Bill No,Date,Customer,Item,HSN,Qty,Taxable Value,GST Rate %,CGST,SGST,Total\n';
  sales.forEach(s => {
    const dt = s.date ? new Date(s.date).toISOString().slice(0, 10) : '';
    (s.items || []).forEach(i => {
      const taxable = (Number(i.price) || 0) * (Number(i.quantity) || 0);
      const rate = Number(i.taxRate) || 0;
      const tax = Number(i.taxAmount) || 0;
      csv += `"${s.billNo || s.id}","${dt}","${s.customerName || 'Walk-in'}","${i.name}","${i.hsnCode || ''}","${i.quantity}","${taxable.toFixed(2)}","${rate}","${(tax / 2).toFixed(2)}","${(tax / 2).toFixed(2)}","${(taxable + tax).toFixed(2)}"\n`;
    });
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `DailyDukaan_GSTR1_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// ===== Day-End Cash Register Tally Modal =====
NavigationManager.prototype.openCashTallyModal = async function() {
  const res = await window.apiFetch('/api/cash-closing');
  const data = res.ok ? await res.json() : { todaySummary: { cashSales: 0, khataCollected: 0, cashPurchases: 0 }, history: [] };
  const s = data.todaySummary || {};
  const old = document.getElementById('cashTallyModal');
  if (old) old.remove();
  const modal = document.createElement('div');
  modal.id = 'cashTallyModal';
  modal.className = 'app-modal show';
  modal.innerHTML = `<div class="modal-content" style="max-width:480px;">
    <div class="modal-header"><h3><i class="fas fa-calculator"></i> Day-End Cash Register Tally</h3><button type="button" class="btn-close" id="btnCloseTally">&times;</button></div>
    <form id="cashTallyForm" style="display:grid; gap:10px; margin-top:12px;">
      <div class="modal-form-grid">
        <div><label style="font-size:12px;">Opening Cash (₹)</label><input type="number" id="ctOpen" value="0" min="0" step="0.01" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;"></div>
        <div><label style="font-size:12px;">Today's Cash Sales (₹)</label><input type="number" id="ctSales" value="${Number(s.cashSales || 0).toFixed(2)}" min="0" step="0.01" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;"></div>
        <div><label style="font-size:12px;">Khata Cash Collected (₹)</label><input type="number" id="ctKhata" value="${Number(s.khataCollected || 0).toFixed(2)}" min="0" step="0.01" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;"></div>
        <div><label style="font-size:12px;">Cash Expenses / Purchases (₹)</label><input type="number" id="ctExp" value="${Number(s.cashPurchases || 0).toFixed(2)}" min="0" step="0.01" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:6px;"></div>
      </div>
      <div><label style="font-size:12px; font-weight:700;">Actual Cash Counted in Drawer (₹)</label><input type="number" id="ctActual" required min="0" step="0.01" placeholder="Count notes & coins" style="width:100%; padding:8px; border:1px solid #2e8b57; border-radius:6px;"></div>
      <div id="ctExpectedBox" style="background:#f0fff0; padding:10px; border-radius:8px; font-size:13px; display:flex; justify-content:space-between;"></div>
      <button type="submit" class="btn primary"><i class="fas fa-check"></i> Save Day-End Closing</button>
    </form>
  </div>`;
  document.body.appendChild(modal);
  const calc = () => {
    const exp = (Number(modal.querySelector('#ctOpen').value) || 0) + (Number(modal.querySelector('#ctSales').value) || 0) + (Number(modal.querySelector('#ctKhata').value) || 0) - (Number(modal.querySelector('#ctExp').value) || 0);
    const act = Number(modal.querySelector('#ctActual').value) || 0;
    const diff = act - exp;
    modal.querySelector('#ctExpectedBox').innerHTML = `<span>Expected: <strong>₹${exp.toFixed(2)}</strong></span><span>Variance: <strong style="color:${diff >= 0 ? '#16a34a' : '#dc2626'};">${diff >= 0 ? '+' : ''}₹${diff.toFixed(2)}</strong></span>`;
  };
  ['#ctOpen', '#ctSales', '#ctKhata', '#ctExp', '#ctActual'].forEach(sel => modal.querySelector(sel).addEventListener('input', calc));
  calc();
  modal.querySelector('#btnCloseTally').onclick = () => modal.remove();
  modal.querySelector('#cashTallyForm').onsubmit = async (e) => {
    e.preventDefault();
    const resPost = await window.apiFetch('/api/cash-closing', {
      method: 'POST',
      body: JSON.stringify({
        openingCash: Number(modal.querySelector('#ctOpen').value) || 0,
        cashSales: Number(modal.querySelector('#ctSales').value) || 0,
        khataCollected: Number(modal.querySelector('#ctKhata').value) || 0,
        cashExpenses: Number(modal.querySelector('#ctExp').value) || 0,
        actualCash: Number(modal.querySelector('#ctActual').value) || 0
      })
    });
    if (resPost.ok) {
      modal.remove();
      alert('Day-End Cash Register Closing saved to SQLite!');
    }
  };
};

// ===== Real-Time SSE Order Alerts + Sound Chime =====
NavigationManager.prototype.playOrderChime = function() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch (_) {}
};

NavigationManager.prototype.connectRealtimeOrders = function() {
  const role = localStorage.getItem('userRole');
  const token = localStorage.getItem('auth_token');
  if (!token || (role !== 'owner' && role !== 'cashier')) return;
  try {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    es.addEventListener('new_order', (e) => {
      this.playOrderChime();
      this.refreshPendingOrderBadge();
      if (this.currentPage === 'customer-orders') this.showCustomerOrders();
      try {
        const ord = JSON.parse(e.data);
        const toast = document.createElement('div');
        toast.style.cssText = 'position:fixed; bottom:80px; right:20px; background:#2e8b57; color:#fff; padding:12px 18px; border-radius:12px; z-index:3000; box-shadow:0 8px 20px rgba(0,0,0,0.2); font-weight:600; cursor:pointer;';
        toast.textContent = `🔔 New Order ${ord.orderNo} from ${ord.customerName} (₹${Number(ord.totalAmount || 0).toFixed(2)})`;
        toast.onclick = () => { this.navigate('customer-orders'); toast.remove(); };
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 6000);
      } catch (_) {}
    });
  } catch (_) {}
};

// ===== Quick Restock & Inventory CSV Export =====
NavigationManager.prototype.quickRestock = function(productId, addQty = 10) {
  const updated = window.dataManager.restockProduct(productId, addQty);
  if (updated) {
    this.showInventory();
    const lsc = document.getElementById('lowStockCountHome');
    if (lsc) lsc.textContent = window.dataManager.getLowStockProducts(this.getLowStockThreshold()).length;
  }
};

NavigationManager.prototype.exportInventoryCSV = function() {
  const products = window.dataManager.getProducts();
  if (!products.length) { alert('No products in inventory.'); return; }
  let csv = 'ID,Name,Category,Stock,Cost Price,Selling Price,Margin\n';
  products.forEach(p => {
    const margin = (Number(p.sellingPrice || 0) - Number(p.costPrice || 0)).toFixed(2);
    csv += `"${p.id}","${String(p.name).replace(/"/g, '""')}","${String(p.category).replace(/"/g, '""')}","${p.stock}","${p.costPrice}","${p.sellingPrice}","${margin}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `DailyDukaan_Inventory_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

// ===== Suppliers & Purchase Restock Management =====
NavigationManager.prototype.showSuppliers = async function() {
  const content = document.getElementById('content');
  if (!content) return;
  const esc = window.escapeHtml || (s => String(s || ''));
  const products = window.dataManager.getProducts();

  content.innerHTML = `
    <div style="padding: 15px; max-width: 1100px; margin: 0 auto;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 18px; flex-wrap:wrap; gap:10px;">
        <h2><i class="fas fa-truck-loading" style="color:#2e8b57;"></i> Suppliers &amp; Stock Restock</h2>
        <button class="btn primary" onclick="navManager.navigate('inventory')" style="padding:8px 14px; font-size:0.9rem;">
          <i class="fas fa-boxes"></i> Back to Inventory
        </button>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap:16px; margin-bottom:20px;">
        <!-- Record Inbound Purchase Restock -->
        <div class="card" style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:18px; box-shadow:0 4px 12px rgba(0,0,0,0.04);">
          <h3 style="margin-top:0; color:#2e8b57;"><i class="fas fa-plus-circle"></i> Record Stock Purchase (Restock)</h3>
          <form id="restockPurchaseForm" style="display:grid; gap:10px;">
            <div>
              <label style="font-size:13px; font-weight:600;">Supplier (Optional)</label>
              <select id="rpSupplier" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
                <option value="">Direct / Wholesale Market</option>
              </select>
            </div>
            <div>
              <label style="font-size:13px; font-weight:600;">Product *</label>
              <select id="rpProduct" required style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
                ${products.map(p => `<option value="${Number(p.id)}" data-cost="${Number(p.costPrice) || 0}">${esc(p.name)} (Stock: ${Number(p.stock) || 0})</option>`).join('')}
              </select>
            </div>
            <div class="modal-form-grid">
              <div>
                <label style="font-size:13px; font-weight:600;">Restock Qty *</label>
                <input type="number" id="rpQty" min="1" value="10" required style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
              </div>
              <div>
                <label style="font-size:13px; font-weight:600;">Unit Cost (₹)</label>
                <input type="number" id="rpCost" min="0" step="0.01" placeholder="Auto" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
              </div>
            </div>
            <button type="submit" class="btn primary" style="margin-top:6px;"><i class="fas fa-check"></i> Add Stock &amp; Save Purchase</button>
            <div id="rpStatus" style="font-size:13px; color:#2e8b57; min-height:18px;"></div>
          </form>
        </div>

        <!-- Add New Supplier -->
        <div class="card" style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:18px; box-shadow:0 4px 12px rgba(0,0,0,0.04);">
          <h3 style="margin-top:0; color:#1F3E5A;"><i class="fas fa-address-book"></i> Add Wholesale Supplier</h3>
          <form id="addSupplierForm" style="display:grid; gap:10px;">
            <div>
              <label style="font-size:13px; font-weight:600;">Supplier / Agency Name *</label>
              <input type="text" id="supName" required placeholder="e.g. Metro Wholesale Distributors" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
            </div>
            <div class="modal-form-grid">
              <div>
                <label style="font-size:13px; font-weight:600;">Phone</label>
                <input type="tel" id="supPhone" placeholder="9876543210" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
              </div>
              <div>
                <label style="font-size:13px; font-weight:600;">Notes / Category</label>
                <input type="text" id="supNotes" placeholder="Grains, Oils, Dairy" style="width:100%; padding:8px; border:1px solid #cbd5e1; border-radius:8px; margin-top:4px;">
              </div>
            </div>
            <button type="submit" class="btn primary" style="margin-top:6px;"><i class="fas fa-plus"></i> Save Supplier</button>
          </form>

          <div style="margin-top:14px;">
            <strong style="font-size:13px; color:#475569;">Saved Suppliers</strong>
            <div id="suppliersList" style="margin-top:8px; max-height:170px; overflow-y:auto; display:grid; gap:6px;">
              <div class="muted">Loading...</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Recent Purchase Ledger -->
      <div class="card" style="background:#fff; border:1px solid #e2e8f0; border-radius:14px; padding:18px; box-shadow:0 4px 12px rgba(0,0,0,0.04);">
        <h3 style="margin-top:0;"><i class="fas fa-history"></i> Recent Restock Purchases</h3>
        <div id="purchasesHistoryList" style="overflow-x:auto;">
          <div class="muted">Loading purchase history...</div>
        </div>
      </div>
    </div>
  `;

  const loadSuppliersData = async () => {
    try {
      const res = await window.apiFetch('/api/suppliers');
      if (!res.ok) return;
      const data = await res.json();
      const supSelect = document.getElementById('rpSupplier');
      const supList = document.getElementById('suppliersList');
      const purchList = document.getElementById('purchasesHistoryList');

      if (supSelect) {
        supSelect.innerHTML = '<option value="">Direct / Wholesale Market</option>' +
          (data.suppliers || []).map(s => `<option value="${Number(s.id)}">${esc(s.name)}</option>`).join('');
      }
      if (supList) {
        supList.innerHTML = (data.suppliers || []).length === 0
          ? '<div class="muted" style="font-size:13px;">No suppliers saved yet.</div>'
          : (data.suppliers || []).map(s => `
              <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; font-size:13px;">
                <div><strong>${esc(s.name)}</strong> ${s.phone ? '• ' + esc(s.phone) : ''} ${s.notes ? '<br><span class="muted">' + esc(s.notes) + '</span>' : ''}</div>
                <button type="button" class="btn-delete" onclick="navManager.deleteSupplier(${Number(s.id)})" style="padding:4px 8px;"><i class="fas fa-trash"></i></button>
              </div>
            `).join('');
      }
      if (purchList) {
        const rows = (data.purchases || []).map(p => {
          const itemsStr = (p.items || []).map(i => `${esc(i.productName)} (×${Number(i.quantity)})`).join(', ');
          return `
            <tr style="border-bottom:1px solid #f1f5f9;">
              <td style="padding:8px;">#${Number(p.id)}</td>
              <td style="padding:8px;">${esc(new Date(p.createdAt).toLocaleString())}</td>
              <td style="padding:8px;">${esc(p.supplierName)}</td>
              <td style="padding:8px;">${itemsStr || '-'}</td>
              <td style="padding:8px; text-align:right; font-weight:700; color:#2e8b57;">₹${Number(p.totalCost || 0).toFixed(2)}</td>
            </tr>
          `;
        }).join('');
        purchList.innerHTML = `
          <table style="width:100%; border-collapse:collapse; font-size:13px;">
            <thead><tr style="background:#f8fafc; border-bottom:2px solid #e2e8f0; text-align:left;"><th style="padding:8px;">ID</th><th style="padding:8px;">Date</th><th style="padding:8px;">Supplier</th><th style="padding:8px;">Items</th><th style="padding:8px; text-align:right;">Total Cost</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5" style="padding:16px; text-align:center;" class="muted">No restock purchases recorded yet.</td></tr>'}</tbody>
          </table>
        `;
      }
    } catch (e) { console.warn('Load suppliers note:', e.message); }
  };

  await loadSuppliersData();

  document.getElementById('addSupplierForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('supName')?.value.trim();
    const phone = document.getElementById('supPhone')?.value.trim();
    const notes = document.getElementById('supNotes')?.value.trim();
    if (!name) return;
    const res = await window.apiFetch('/api/suppliers', {
      method: 'POST',
      body: JSON.stringify({ name, phone, notes })
    });
    if (res.ok) {
      e.target.reset();
      await loadSuppliersData();
    }
  });

  document.getElementById('restockPurchaseForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const supplierId = document.getElementById('rpSupplier')?.value || null;
    const productId = parseInt(document.getElementById('rpProduct')?.value, 10);
    const quantity = Number(document.getElementById('rpQty')?.value);
    const unitCost = Number(document.getElementById('rpCost')?.value) || 0;
    const statusEl = document.getElementById('rpStatus');

    const res = await window.apiFetch('/api/suppliers/purchases', {
      method: 'POST',
      body: JSON.stringify({ supplierId, items: [{ productId, quantity, unitCost }] })
    });
    if (res.ok) {
      await window.dataManager.syncFromServer();
      if (statusEl) statusEl.textContent = `Restocked +${quantity} units and logged purchase!`;
      await loadSuppliersData();
    } else {
      const err = await res.json().catch(() => ({}));
      if (statusEl) statusEl.textContent = err.error || 'Failed to record purchase.';
    }
  });
};

NavigationManager.prototype.deleteSupplier = async function(id) {
  if (!confirm('Remove this supplier?')) return;
  const res = await window.apiFetch(`/api/suppliers/${id}`, { method: 'DELETE' });
  if (res.ok) this.showSuppliers();
};

// ===== Live Pending Orders Badge & Keyboard Shortcut =====
NavigationManager.prototype.refreshPendingOrderBadge = async function() {
  if (localStorage.getItem('userRole') !== 'owner' || !localStorage.getItem('auth_token')) return;
  try {
    const res = await window.apiFetch('/api/orders');
    if (!res.ok) return;
    const orders = await res.json();
    const pendingCount = Array.isArray(orders) ? orders.filter(o => o.status === 'placed').length : 0;
    ['nav-orders', 'footer-orders'].forEach(elId => {
      const el = document.getElementById(elId);
      if (!el) return;
      el.style.position = 'relative';
      let badge = el.querySelector('.live-order-badge');
      if (pendingCount > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'live-order-badge';
          badge.style.cssText = 'position:absolute; top:2px; right:6px; background:#e11d48; color:#fff; font-size:11px; font-weight:800; padding:1px 6px; border-radius:999px; box-shadow:0 2px 6px rgba(0,0,0,0.2);';
          el.appendChild(badge);
        }
        badge.textContent = pendingCount;
      } else if (badge) {
        badge.remove();
      }
    });
  } catch (_) {}
};

// Keyboard shortcut '/' focuses active search input on Billing or Inventory
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    const search = document.getElementById('productSearch') || document.getElementById('inventorySearch');
    if (search) {
      e.preventDefault();
      search.focus();
    }
  }
});

// Create global navigation manager
window.navManager = new NavigationManager();
setTimeout(() => {
  window.navManager.refreshPendingOrderBadge();
  window.navManager.connectRealtimeOrders();
}, 800);
setInterval(() => window.navManager.refreshPendingOrderBadge(), 20000);
