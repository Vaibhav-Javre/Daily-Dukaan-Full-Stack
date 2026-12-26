// Data Management System for DailyDukaan (SQLite-synced, Offline POS Queue & XSS helpers)
window.escapeHtml = function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

window.apiFetch = async function apiFetch(url, options = {}) {
    const token = localStorage.getItem('auth_token') || '';
    const headers = {
        ...(options.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
    };
    if (options.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }
    return fetch(url, {
        ...options,
        headers,
        credentials: 'same-origin'
    });
};

class DataManager {
    constructor() {
        this.initializeData();
        this._syncing = null;
        window.addEventListener('online', () => {
            this.flushOfflineSales().catch(() => {});
        });
    }

    _key(base) {
        const email = (localStorage.getItem('userEmail') || 'guest').toLowerCase();
        return `${base}_${email}`;
    }

    _normalizeImgPath(src) {
        if (!src || typeof src !== 'string') return 'images/logo3.png';
        if (src.startsWith('images/') || src.startsWith('uploads/') || src.startsWith('http') || src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/')) {
            return src;
        }
        return `images/${src}`;
    }

    initializeData() {
        const keys = ['products', 'sales', 'customers', 'settlements', 'offline_sales_queue', 'held_bills'];
        keys.forEach((base) => {
            const key = this._key(base);
            if (!localStorage.getItem(key)) {
                localStorage.setItem(key, JSON.stringify([]));
            }
        });
    }

    // Held / Parked Bills
    getHeldBills() {
        return JSON.parse(localStorage.getItem(this._key('held_bills')) || '[]');
    }

    saveHeldBills(bills) {
        localStorage.setItem(this._key('held_bills'), JSON.stringify(bills || []));
    }

    // Offline POS Queue
    getOfflineQueue() {
        return JSON.parse(localStorage.getItem(this._key('offline_sales_queue')) || '[]');
    }

    queueOfflineSale(payload) {
        const q = this.getOfflineQueue();
        q.push({ payload, queuedAt: new Date().toISOString() });
        localStorage.setItem(this._key('offline_sales_queue'), JSON.stringify(q));
    }

    async flushOfflineSales() {
        const q = this.getOfflineQueue();
        if (!q.length || !navigator.onLine) return 0;
        const remaining = [];
        let synced = 0;
        for (const entry of q) {
            try {
                const res = await window.apiFetch('/api/sales', {
                    method: 'POST',
                    body: JSON.stringify(entry.payload)
                });
                if (res.ok) synced++;
                else remaining.push(entry);
            } catch (_) {
                remaining.push(entry);
            }
        }
        localStorage.setItem(this._key('offline_sales_queue'), JSON.stringify(remaining));
        return synced;
    }

    // Upload base64 photo to public/uploads/ so SQLite stays lightweight
    async uploadImageIfBase64(photo) {
        if (typeof photo !== 'string' || !photo.startsWith('data:image/')) {
            return this._normalizeImgPath(photo);
        }
        try {
            const res = await window.apiFetch('/api/products/upload', {
                method: 'POST',
                body: JSON.stringify({ dataUrl: photo })
            });
            if (res.ok) {
                const data = await res.json();
                if (data.path) return data.path;
            }
        } catch (_) {}
        return photo;
    }

    async syncFromServer() {
        if (this._syncing) return this._syncing;
        this._syncing = (async () => {
            try {
                const role = localStorage.getItem('userRole');
                const token = localStorage.getItem('auth_token');
                const isStoreStaff = role === 'owner' || role === 'cashier';

                if (token && isStoreStaff) {
                    await this.flushOfflineSales();
                }

                const prodRes = await window.apiFetch('/api/products');
                if (prodRes.ok) {
                    const serverProducts = await prodRes.json();
                    if (Array.isArray(serverProducts) && serverProducts.length > 0) {
                        const normalized = serverProducts.map(p => ({
                            ...p,
                            costPrice: Number(p.costPrice) || 0,
                            sellingPrice: Number(p.sellingPrice) || 0,
                            stock: Number(p.stock) || 0,
                            taxRate: Number(p.taxRate) || 0,
                            unit: p.unit || 'pcs',
                            sku: p.sku || '',
                            hsnCode: p.hsnCode || '',
                            batchNo: p.batchNo || '',
                            expiryDate: p.expiryDate || '',
                            photo: this._normalizeImgPath(p.photo),
                            image: this._normalizeImgPath(p.photo)
                        }));
                        this.saveProducts(normalized);
                    }
                }

                if (token && isStoreStaff) {
                    const [salesRes, custRes, settleRes] = await Promise.all([
                        window.apiFetch('/api/sales'),
                        window.apiFetch('/api/customers'),
                        window.apiFetch('/api/customers/settlements')
                    ]);
                    if (salesRes.ok) {
                        const sales = await salesRes.json();
                        if (Array.isArray(sales)) {
                            localStorage.setItem(this._key('sales'), JSON.stringify(sales));
                        }
                    }
                    if (custRes.ok) {
                        const customers = await custRes.json();
                        if (Array.isArray(customers)) {
                            localStorage.setItem(this._key('customers'), JSON.stringify(customers));
                        }
                    }
                    if (settleRes.ok) {
                        const settlements = await settleRes.json();
                        if (Array.isArray(settlements)) {
                            localStorage.setItem(this._key('settlements'), JSON.stringify(settlements));
                        }
                    }
                }
            } catch (err) {
                console.warn('Background DB sync note:', err.message);
            } finally {
                this._syncing = null;
            }
        })();
        return this._syncing;
    }

    // Settlements
    getSettlements() {
        return JSON.parse(localStorage.getItem(this._key('settlements')) || '[]');
    }

    addSettlement(entry) {
        const settlements = this.getSettlements();
        const newId = Math.max(...settlements.map(s => s.id || 0), 0) + 1;
        const safeAmount = Number(entry.amount) || 0;
        const record = {
            id: newId,
            customerId: entry.customerId,
            customerName: entry.customerName || '',
            customerPhone: entry.customerPhone || '',
            amount: safeAmount,
            notes: entry.notes || '',
            date: entry.date || new Date().toISOString()
        };
        settlements.push(record);
        localStorage.setItem(this._key('settlements'), JSON.stringify(settlements));

        const role = localStorage.getItem('userRole');
        if (entry.customerId && safeAmount > 0 && (role === 'owner' || role === 'cashier')) {
            window.apiFetch(`/api/customers/${entry.customerId}/settle`, {
                method: 'POST',
                body: JSON.stringify({ amount: safeAmount, notes: entry.notes || '' })
            }).catch(e => console.warn('Settlement sync note:', e.message));
        }

        return record;
    }

    // Product Management
    getProducts() {
        let raw = JSON.parse(localStorage.getItem(this._key('products')) || '[]');
        if (!Array.isArray(raw) || raw.length === 0) {
            raw = [
                { id: 1, sku: '890171911001', name: 'Parle-G Glucose Biscuits', category: 'Snacks', sellingPrice: 20, costPrice: 16, stock: 50, unit: 'pack', taxRate: 18, hsnCode: '1905', photo: 'images/biscuit.jpg' },
                { id: 2, sku: '890172512002', name: 'Aashirvaad Shudh Chakki Atta 5kg', category: 'Grains & Pulses', sellingPrice: 245, costPrice: 215, stock: 40, unit: 'pack', taxRate: 5, hsnCode: '1101', photo: 'images/Flour.jpeg' },
                { id: 3, sku: '890131413003', name: 'Fortune Sunlite Sunflower Oil 1L', category: 'Oils', sellingPrice: 145, costPrice: 128, stock: 35, unit: 'L', taxRate: 5, hsnCode: '1512', photo: 'images/oils.jpg' },
                { id: 4, sku: '890159514004', name: 'India Gate Basmati Rice 1kg', category: 'Grains & Pulses', sellingPrice: 120, costPrice: 98, stock: 45, unit: 'kg', taxRate: 5, hsnCode: '1006', photo: 'images/rice.jpg' },
                { id: 5, sku: '890404395005', name: 'Tata Salt Vacuum Evaporated 1kg', category: 'Daily Use Products', sellingPrice: 28, costPrice: 22, stock: 60, unit: 'kg', taxRate: 0, hsnCode: '2501', photo: 'images/salt.jpg' },
                { id: 6, sku: '890103066006', name: 'Red Label Natural Care Tea 250g', category: 'Beverages', sellingPrice: 140, costPrice: 115, stock: 30, unit: 'pack', taxRate: 5, hsnCode: '0902', photo: 'images/Tea.jpg' },
                { id: 7, sku: '890131407007', name: 'Colgate Strong Teeth Toothpaste 150g', category: 'Personal Care', sellingPrice: 65, costPrice: 52, stock: 30, unit: 'pcs', taxRate: 18, hsnCode: '3306', photo: 'images/colgate.webp' },
                { id: 8, sku: '890103078008', name: 'Vim Dishwash Gel Lemon 500ml', category: 'Cleaning Supplies', sellingPrice: 110, costPrice: 90, stock: 25, unit: 'pcs', taxRate: 18, hsnCode: '3402', photo: 'images/Dish.jpeg' },
                { id: 9, sku: '890103089009', name: 'Clinic Plus Strong & Long Shampoo 340ml', category: 'Personal Care', sellingPrice: 180, costPrice: 150, stock: 20, unit: 'pcs', taxRate: 18, hsnCode: '3305', photo: 'images/shampoo.webp' },
                { id: 10, sku: '890123450010', name: 'Premium Pure Refined Sugar 1kg', category: 'Daily Use Products', sellingPrice: 48, costPrice: 40, stock: 50, unit: 'kg', taxRate: 5, hsnCode: '1701', photo: 'images/sugar.jpg' }
            ];
            this.saveProducts(raw);
        }
        const cleaned = this.sanitizeProducts(raw);
        if (JSON.stringify(raw) !== JSON.stringify(cleaned)) {
            this.saveProducts(cleaned);
        }
        return cleaned;
    }

    saveProducts(products) {
        localStorage.setItem(this._key('products'), JSON.stringify(products));
    }

    sanitizeProducts(products) {
        if (!Array.isArray(products)) return [];
        const seen = new Set();
        const isNotebook = (text) => typeof text === 'string' && /notebook/i.test(text);
        const valid = products.filter(p => {
            if (!p || typeof p !== 'object') return false;
            if (typeof p.id !== 'number') return false;
            if (seen.has(p.id)) return false;
            if (isNotebook(p.name) || isNotebook(p.category)) return false;
            const hasName = typeof p.name === 'string' && p.name.trim().length > 0;
            const hasCategory = typeof p.category === 'string' && p.category.trim().length > 0;
            const hasStock = typeof p.stock === 'number' && Number.isFinite(p.stock);
            const hasSell = typeof p.sellingPrice === 'number' && Number.isFinite(p.sellingPrice);
            const hasCost = typeof p.costPrice === 'number' && Number.isFinite(p.costPrice);
            if (!(hasName && hasCategory && hasStock && hasSell && hasCost)) return false;
            seen.add(p.id);
            return true;
        }).map(p => ({
            ...p,
            unit: p.unit || 'pcs',
            taxRate: Number(p.taxRate) || 0,
            sku: p.sku || '',
            hsnCode: p.hsnCode || '',
            batchNo: p.batchNo || '',
            expiryDate: p.expiryDate || '',
            photo: p.photo ? this._normalizeImgPath(p.photo) : undefined,
            image: p.image ? this._normalizeImgPath(p.image) : (p.photo ? this._normalizeImgPath(p.photo) : 'images/logo3.png')
        }));
        return valid;
    }

    addProduct(product) {
        const products = this.getProducts();
        const tempId = Math.max(...products.map(p => p.id), 0) + 1;
        const normalizedImg = this._normalizeImgPath(product.image || product.photo);
        const newProd = {
            ...product,
            id: tempId,
            unit: product.unit || 'pcs',
            taxRate: Number(product.taxRate) || 0,
            sku: product.sku || '',
            hsnCode: product.hsnCode || '',
            batchNo: product.batchNo || '',
            expiryDate: product.expiryDate || '',
            photo: normalizedImg,
            image: normalizedImg
        };
        products.push(newProd);
        this.saveProducts(products);

        const role = localStorage.getItem('userRole');
        if (role === 'owner' || role === 'cashier') {
            (async () => {
                const uploadedPath = await this.uploadImageIfBase64(normalizedImg);
                const res = await window.apiFetch('/api/products', {
                    method: 'POST',
                    body: JSON.stringify({
                        sku: newProd.sku,
                        name: newProd.name,
                        category: newProd.category,
                        sellingPrice: newProd.sellingPrice,
                        costPrice: newProd.costPrice,
                        stock: newProd.stock,
                        unit: newProd.unit,
                        taxRate: newProd.taxRate,
                        hsnCode: newProd.hsnCode,
                        batchNo: newProd.batchNo,
                        expiryDate: newProd.expiryDate,
                        photo: uploadedPath
                    })
                });
                if (res.ok) {
                    const created = await res.json();
                    const current = this.getProducts();
                    const idx = current.findIndex(p => p.id === tempId);
                    if (idx !== -1) {
                        current[idx].id = created.id;
                        current[idx].photo = uploadedPath;
                        current[idx].image = uploadedPath;
                        this.saveProducts(current);
                    }
                }
            })().catch(e => console.warn('Product add sync note:', e.message));
        }

        return newProd;
    }

    updateProduct(id, updatedProduct) {
        const products = this.getProducts();
        const index = products.findIndex(p => p.id === id);
        if (index !== -1) {
            const merged = { ...products[index], ...updatedProduct };
            if (updatedProduct.image || updatedProduct.photo) {
                const img = this._normalizeImgPath(updatedProduct.image || updatedProduct.photo);
                merged.image = img;
                merged.photo = img;
            }
            products[index] = merged;
            this.saveProducts(products);

            const role = localStorage.getItem('userRole');
            if (role === 'owner' || role === 'cashier') {
                (async () => {
                    const photoPath = await this.uploadImageIfBase64(merged.photo || merged.image);
                    await window.apiFetch(`/api/products/${id}`, {
                        method: 'PUT',
                        body: JSON.stringify({
                            sku: merged.sku,
                            name: merged.name,
                            category: merged.category,
                            sellingPrice: merged.sellingPrice,
                            costPrice: merged.costPrice,
                            stock: merged.stock,
                            unit: merged.unit,
                            taxRate: merged.taxRate,
                            hsnCode: merged.hsnCode,
                            batchNo: merged.batchNo,
                            expiryDate: merged.expiryDate,
                            photo: photoPath
                        })
                    });
                })().catch(e => console.warn('Product update sync note:', e.message));
            }
            return merged;
        }
        return null;
    }

    restockProduct(productId, amount = 0) {
        const products = this.getProducts();
        const index = products.findIndex(p => p.id === productId);
        if (index === -1) return null;
        const current = Number(products[index].stock) || 0;
        const add = Number(amount) || 0;
        const nextStock = Math.max(0, Number((current + add).toFixed(3)));
        return this.updateProduct(productId, { stock: nextStock });
    }

    deleteProduct(id) {
        const products = this.getProducts();
        const filteredProducts = products.filter(p => p.id !== id);
        this.saveProducts(filteredProducts);

        if (localStorage.getItem('userRole') === 'owner') {
            window.apiFetch(`/api/products/${id}`, { method: 'DELETE' })
                .catch(e => console.warn('Product delete sync note:', e.message));
        }
        return filteredProducts;
    }

    getExpiringProducts(withinDays = 7) {
        const now = new Date();
        const cutoff = new Date(now.getTime() + withinDays * 24 * 60 * 60 * 1000);
        return this.getProducts()
            .filter(p => p.expiryDate && !isNaN(new Date(p.expiryDate).getTime()))
            .filter(p => new Date(p.expiryDate) <= cutoff)
            .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));
    }

    getProductsByCategory(category) {
        return this.getProducts().filter(p => p.category === category);
    }

    searchProducts(query) {
        const products = this.getProducts();
        const q = query.toLowerCase();
        return products.filter(p =>
            p.name.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            (p.sku && p.sku.toLowerCase().includes(q))
        );
    }

    // Sales Management
    getSales() {
        return JSON.parse(localStorage.getItem(this._key('sales')) || '[]');
    }

    addSale(sale) {
        const sales = this.getSales();
        const newId = Math.max(...sales.map(s => s.id || 0), 0) + 1;
        sale.id = newId;
        sale.date = new Date().toISOString();
        sales.push(sale);
        localStorage.setItem(this._key('sales'), JSON.stringify(sales));

        (sale.items || []).forEach(item => {
            this.updateProductStock(item.productId, -item.quantity);
        });

        const role = localStorage.getItem('userRole');
        if (role === 'owner' || role === 'cashier') {
            const payload = {
                billNo: sale.billNo,
                customerName: sale.customerName,
                customerPhone: sale.customerPhone,
                paymentMethod: sale.paymentMethod || (sale.paymentStatus === 'pending' ? 'pay-later' : 'cash'),
                paymentStatus: sale.paymentStatus || 'paid',
                discountAmount: Number(sale.discountAmount) || 0,
                includeGst: Boolean(sale.includeGst),
                items: sale.items || []
            };
            if (!navigator.onLine) {
                this.queueOfflineSale(payload);
            } else {
                window.apiFetch('/api/sales', {
                    method: 'POST',
                    body: JSON.stringify(payload)
                })
                .then(r => r.ok ? r.json() : null)
                .then(saved => {
                    if (saved && saved.id) {
                        const current = this.getSales();
                        const idx = current.findIndex(s => s.id === newId);
                        if (idx !== -1) {
                            current[idx].id = saved.id;
                            localStorage.setItem(this._key('sales'), JSON.stringify(current));
                        }
                    }
                })
                .catch(() => this.queueOfflineSale(payload));
            }
        }

        return sale;
    }

    updateProductStock(productId, quantityChange) {
        const products = this.getProducts();
        const product = products.find(p => p.id === productId);
        if (product) {
            product.stock = Math.max(0, Number(((Number(product.stock) || 0) + quantityChange).toFixed(3)));
            this.saveProducts(products);
        }
    }

    // Analytics
    getTodaysSales() {
        const today = new Date().toDateString();
        return this.getSales().filter(sale =>
            new Date(sale.date).toDateString() === today
        );
    }

    getWeeklySales() {
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        return this.getSales().filter(sale =>
            new Date(sale.date) >= weekAgo
        );
    }

    getMonthlySales() {
        const monthAgo = new Date();
        monthAgo.setMonth(monthAgo.getMonth() - 1);
        return this.getSales().filter(sale =>
            new Date(sale.date) >= monthAgo
        );
    }

    getTotalRevenue(sales = null) {
        const salesData = sales || this.getSales();
        return salesData.reduce((total, sale) => total + (Number(sale.total) || 0), 0);
    }

    getTotalProfit(sales = null) {
        const salesData = sales || this.getSales();
        const products = this.getProducts();
        return salesData.reduce((total, sale) => {
            if (typeof sale.totalProfit === 'number') return total + sale.totalProfit;
            const saleProfit = (sale.items || []).reduce((itemTotal, item) => {
                const product = products.find(p => p.id === item.productId);
                if (product) {
                    return itemTotal + ((item.price - product.costPrice) * item.quantity);
                }
                return itemTotal;
            }, 0);
            return total + saleProfit;
        }, 0);
    }

    getLowStockProducts(threshold = 5) {
        const seen = new Set();
        return this.getProducts()
            .filter(p => p && typeof p.id === 'number' && !seen.has(p.id) && (seen.add(p.id) || true))
            .filter(p => typeof p.stock === 'number' && p.stock <= threshold && p.stock >= 0)
            .sort((a, b) => a.stock - b.stock);
    }

    getTopSellingProducts(limit = 5) {
        const sales = this.getSales();
        const productSales = {};

        sales.forEach(sale => {
            (sale.items || []).forEach(item => {
                if (productSales[item.productId]) {
                    productSales[item.productId] += item.quantity;
                } else {
                    productSales[item.productId] = item.quantity;
                }
            });
        });

        const products = this.getProducts();
        return Object.entries(productSales)
            .sort(([, a], [, b]) => b - a)
            .slice(0, limit)
            .map(([productId, quantity]) => {
                const product = products.find(p => p.id === parseInt(productId, 10));
                return { ...product, soldQuantity: quantity };
            });
    }

    getCategories() {
        const products = this.getProducts();
        const categories = [...new Set(products.map(p => p.category))];
        return categories.map(category => ({
            name: category,
            count: products.filter(p => p.category === category).length,
            totalStock: products.filter(p => p.category === category)
                .reduce((total, p) => total + p.stock, 0)
        }));
    }

    // Customer Management (Khata)
    getCustomers() {
        return JSON.parse(localStorage.getItem(this._key('customers')) || '[]');
    }

    addCustomer(customer) {
        const customers = this.getCustomers();
        const tempId = Math.max(...customers.map(c => c.id || 0), 0) + 1;
        customer.id = tempId;
        customer.createdDate = new Date().toISOString();
        customers.push(customer);
        localStorage.setItem(this._key('customers'), JSON.stringify(customers));

        const role = localStorage.getItem('userRole');
        if (role === 'owner' || role === 'cashier') {
            window.apiFetch('/api/customers', {
                method: 'POST',
                body: JSON.stringify({
                    name: customer.name,
                    phone: customer.phone || '',
                    email: customer.email || '',
                    pendingAmount: Number(customer.pendingAmount) || 0
                })
            })
            .then(r => r.ok ? r.json() : null)
            .then(created => {
                if (created && created.id && created.id !== tempId) {
                    const current = this.getCustomers();
                    const idx = current.findIndex(c => c.id === tempId);
                    if (idx !== -1) {
                        current[idx].id = created.id;
                        localStorage.setItem(this._key('customers'), JSON.stringify(current));
                    }
                }
            })
            .catch(e => console.warn('Customer add sync note:', e.message));
        }

        return customer;
    }

    updateCustomer(customerId, fields) {
        const customers = this.getCustomers();
        const idx = customers.findIndex(c => c.id === customerId);
        if (idx !== -1) {
            customers[idx] = { ...customers[idx], ...fields };
            localStorage.setItem(this._key('customers'), JSON.stringify(customers));

            const role = localStorage.getItem('userRole');
            if (role === 'owner' || role === 'cashier') {
                window.apiFetch(`/api/customers/${customerId}`, {
                    method: 'PUT',
                    body: JSON.stringify(customers[idx])
                }).catch(e => console.warn('Customer update sync note:', e.message));
            }
            return customers[idx];
        }
        return null;
    }

    getPayLaterCustomers() {
        return this.getCustomers().filter(c => c.pendingAmount > 0);
    }

    updateCustomerBalance(customerId, amount) {
        const customers = this.getCustomers();
        const idx = customers.findIndex(c => c.id === customerId);
        if (idx !== -1) {
            const current = Number(customers[idx].pendingAmount) || 0;
            const delta = Number(amount) || 0;
            const nextPending = Math.max(0, current + delta);
            customers[idx].pendingAmount = nextPending;
            localStorage.setItem(this._key('customers'), JSON.stringify(customers));

            const role = localStorage.getItem('userRole');
            if (role === 'owner' || role === 'cashier') {
                window.apiFetch(`/api/customers/${customerId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ pendingAmount: nextPending })
                }).catch(e => console.warn('Balance sync note:', e.message));
            }
        }
    }

    setCustomerPendingAmount(customerId, newAmount) {
        const customers = this.getCustomers();
        const idx = customers.findIndex(c => c.id === customerId);
        if (idx !== -1) {
            const val = Number(newAmount);
            const nextPending = Number.isFinite(val) && val >= 0 ? val : 0;
            customers[idx].pendingAmount = nextPending;
            localStorage.setItem(this._key('customers'), JSON.stringify(customers));

            const role = localStorage.getItem('userRole');
            if (role === 'owner' || role === 'cashier') {
                window.apiFetch(`/api/customers/${customerId}`, {
                    method: 'PUT',
                    body: JSON.stringify({ pendingAmount: nextPending })
                }).catch(e => console.warn('Pending amount sync note:', e.message));
            }
            return customers[idx];
        }
        return null;
    }

    deleteCustomer(customerId) {
        const customers = this.getCustomers();
        const updated = customers.filter(c => c.id !== customerId);
        localStorage.setItem(this._key('customers'), JSON.stringify(updated));

        if (localStorage.getItem('userRole') === 'owner') {
            window.apiFetch(`/api/customers/${customerId}`, { method: 'DELETE' })
                .catch(e => console.warn('Customer delete sync note:', e.message));
        }
        return updated;
    }
}

window.dataManager = new DataManager();
