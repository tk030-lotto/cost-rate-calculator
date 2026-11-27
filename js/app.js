/**
 * @file app.js
 * @description アプリケーションエントリーポイント、状態管理・イベント統括
 */

(function(global) {
    const unitsMod = global.CostCalcUnits;
    const calcMod = global.CostCalcCalculator;
    const storageMod = global.CostCalcStorage;
    const renderMod = global.CostCalcRender;

    // Application State
    let state = {
        productName: '',
        sellingPrice: 1000,
        targetCostRate: 30,
        materials: []
    };

    // DOM References
    let productNameInput;
    let sellingPriceInput;
    let targetCostRateInput;
    let materialsContainer;
    let materialCountBadge;
    let btnAddMaterial;
    let btnCopyResult;
    let btnClearAll;
    let confirmDialog;
    let btnConfirmCancel;
    let btnConfirmOk;
    let toastEl;
    let toastTimer = null;
    let resultElements;
    let undoState = null;
    let lastSummary = null;

    function cloneState(src) {
        return {
            productName: src.productName || '',
            sellingPrice: src.sellingPrice,
            targetCostRate: src.targetCostRate,
            materials: JSON.parse(JSON.stringify(src.materials || []))
        };
    }

    function init() {
        productNameInput = document.getElementById('product-name');
        sellingPriceInput = document.getElementById('selling-price');
        targetCostRateInput = document.getElementById('target-cost-rate');
        materialsContainer = document.getElementById('materials-container');
        materialCountBadge = document.getElementById('material-count-badge');
        btnAddMaterial = document.getElementById('btn-add-material');
        btnCopyResult = document.getElementById('btn-copy-result');
        btnClearAll = document.getElementById('btn-clear-all');
        confirmDialog = document.getElementById('confirm-dialog');
        btnConfirmCancel = document.getElementById('btn-confirm-cancel');
        btnConfirmOk = document.getElementById('btn-confirm-ok');
        toastEl = document.getElementById('toast');

        resultElements = {
            resCostRate: document.getElementById('res-cost-rate'),
            resGaugeBadge: document.getElementById('res-gauge-badge'),
            resTotalCost: document.getElementById('res-total-cost'),
            resSellingPrice: document.getElementById('res-selling-price'),
            resGrossProfit: document.getElementById('res-gross-profit'),
            resGrossProfitRate: document.getElementById('res-gross-profit-rate'),
            reverseCalcBox: document.getElementById('reverse-calc-box'),
            resTargetRateLabel: document.getElementById('res-target-rate-label'),
            resTargetSellingPrice: document.getElementById('res-target-selling-price'),
            targetRateError: document.getElementById('target-rate-error')
        };

        setupEventListeners();

        const saved = storageMod.loadState();
        if (saved !== null) {
            state = saved;
            syncInputsFromState();
        } else {
            loadPreset('hamburg', { silent: true });
        }

        render();
    }

    function setupEventListeners() {
        productNameInput.addEventListener('input', (e) => {
            state.productName = e.target.value;
            saveAndRender();
        });

        sellingPriceInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            state.sellingPrice = (!isNaN(val) && val > 0) ? val : 0;
            saveAndRender();
        });

        targetCostRateInput.addEventListener('input', (e) => {
            const rawStr = e.target.value.trim();
            if (rawStr === '') {
                state.targetCostRate = 0;
            } else {
                const val = parseFloat(rawStr);
                state.targetCostRate = isNaN(val) ? -1 : val;
            }
            saveAndRender();
        });

        btnAddMaterial.addEventListener('click', addMaterialItem);
        btnCopyResult.addEventListener('click', handleCopyResult);
        btnClearAll.addEventListener('click', handleClearAll);

        document.querySelectorAll('.quick-chip').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const target = e.currentTarget;
                if (target.dataset.val) {
                    state.sellingPrice = parseFloat(target.dataset.val);
                    sellingPriceInput.value = target.dataset.val;
                    saveAndRender();
                } else if (target.dataset.target) {
                    state.targetCostRate = parseFloat(target.dataset.target);
                    targetCostRateInput.value = target.dataset.target;
                    saveAndRender();
                }
            });
        });

        document.querySelectorAll('.preset-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const presetId = e.currentTarget.dataset.preset;
                if (presetId) loadPreset(presetId);
            });
        });

        if (btnConfirmCancel) {
            btnConfirmCancel.addEventListener('click', closeConfirmDialog);
        }
        if (btnConfirmOk) {
            btnConfirmOk.addEventListener('click', executeClearAll);
        }
        if (confirmDialog) {
            confirmDialog.addEventListener('click', (e) => {
                if (e.target === confirmDialog) {
                    closeConfirmDialog();
                }
            });
        }
        document.addEventListener('keydown', (e) => {
            if (!confirmDialog || confirmDialog.hidden) return;
            if (e.key === 'Escape') {
                closeConfirmDialog();
                return;
            }
            if (e.key === 'Tab') {
                const focusables = [btnConfirmCancel, btnConfirmOk].filter(Boolean);
                if (focusables.length === 0) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey) {
                    if (document.activeElement === first || !confirmDialog.contains(document.activeElement)) {
                        e.preventDefault();
                        last.focus();
                    }
                } else if (document.activeElement === last || !confirmDialog.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                }
            }
        });
    }

    function restoreUndoState() {
        if (!undoState) return;
        state = cloneState(undoState);
        undoState = null;
        syncInputsFromState();
        const savedOk = saveAndRender();
        if (savedOk) {
            showToast('直前の状態に戻しました');
        }
    }

    function loadPreset(presetId, options = {}) {
        const preset = storageMod.PRESETS.find(p => p.id === presetId);
        if (!preset) return;

        if (!options.silent) {
            undoState = cloneState(state);
        }
        state = {
            productName: preset.name || '',
            sellingPrice: preset.sellingPrice,
            targetCostRate: preset.targetCostRate,
            materials: JSON.parse(JSON.stringify(preset.materials))
        };
        syncInputsFromState();
        const savedOk = saveAndRender();
        if (!options.silent && savedOk) {
            showToast(`プリセット「${preset.name}」を読み込みました`, { onUndo: restoreUndoState });
        }
    }

    function syncInputsFromState() {
        productNameInput.value = state.productName || '';
        sellingPriceInput.value = state.sellingPrice > 0 ? String(state.sellingPrice) : '';
        targetCostRateInput.value = state.targetCostRate > 0 ? String(state.targetCostRate) : '';
        renderMaterials();
    }

    function addMaterialItem() {
        const newId = 'm_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
        state.materials.push({
            id: newId,
            name: '',
            usageAmount: 100,
            usageUnit: 'g',
            purchaseAmount: 1,
            purchaseUnit: 'kg',
            purchasePrice: 1000
        });
        renderMaterials();
        saveAndRender();
    }

    function renderMaterials() {
        renderMod.renderMaterialsList({
            container: materialsContainer,
            countBadge: materialCountBadge,
            materials: state.materials,
            onFieldChange: (id, field, value) => {
                const item = state.materials.find(m => m.id === id);
                if (item) {
                    item[field] = value;
                    if (field === 'usageUnit' && !unitsMod.areUnitsCompatible(item.usageUnit, item.purchaseUnit)) {
                        item.purchaseUnit = unitsMod.getDefaultPurchaseUnit(item.usageUnit);
                        if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
                            const rowEl = materialsContainer.querySelector(`.material-item[data-id="${CSS.escape(String(id))}"]`);
                            const purchaseSelect = rowEl ? rowEl.querySelector('select[data-field="purchaseUnit"]') : null;
                            if (purchaseSelect) {
                                purchaseSelect.value = item.purchaseUnit;
                            }
                        }
                    }
                    saveAndRender();
                }
            },
            onRemove: (id) => {
                undoState = cloneState(state);
                state.materials = state.materials.filter(m => m.id !== id);
                renderMaterials();
                const savedOk = saveAndRender();
                if (savedOk) {
                    showToast('材料を削除しました', { onUndo: restoreUndoState });
                }
            }
        });
    }

    function getCurrentSummary() {
        return calcMod.calculateCostSummary({
            materials: state.materials,
            sellingPrice: state.sellingPrice,
            targetCostRate: state.targetCostRate
        });
    }

    function saveAndRender() {
        const savedOk = storageMod.saveState(state);
        render();
        if (!savedOk) {
            showToast('データの保存に失敗しました（ブラウザの保存領域・設定をご確認ください）');
        }
        return savedOk;
    }

    function render() {
        const summary = getCurrentSummary();
        lastSummary = summary;
        const isTargetRateInvalid = targetCostRateInput.value.trim() !== '' && summary.targetCostRate === null;

        renderMod.renderSummaryPanel({
            summary,
            elements: resultElements,
            isTargetRateInvalid
        });
    }

    function handleCopyResult() {
        if (btnCopyResult.disabled) return;
        btnCopyResult.disabled = true;

        const summary = lastSummary || getCurrentSummary();

        const text = storageMod.formatResultAsText({
            productName: state.productName,
            summary
        });

        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
            btnCopyResult.disabled = false;
            showToast('この環境ではクリップボードへのコピーを利用できません');
            return;
        }

        try {
            navigator.clipboard.writeText(text).then(() => {
                showToast('📋 計算結果をクリップボードにコピーしました');
            }).catch(() => {
                showToast('コピーに失敗しました');
            }).finally(() => {
                btnCopyResult.disabled = false;
            });
        } catch (e) {
            btnCopyResult.disabled = false;
            showToast('コピーに失敗しました');
        }
    }

    function handleClearAll() {
        if (!confirmDialog) return;
        confirmDialog.hidden = false;
        if (btnConfirmCancel) {
            btnConfirmCancel.focus();
        }
    }

    function closeConfirmDialog() {
        if (!confirmDialog) return;
        confirmDialog.hidden = true;
        if (btnClearAll) {
            btnClearAll.focus();
        }
    }

    function executeClearAll() {
        undoState = cloneState(state);
        closeConfirmDialog();
        const clearedOk = storageMod.clearState();
        state = {
            productName: '',
            sellingPrice: 1000,
            targetCostRate: 30,
            materials: []
        };
        syncInputsFromState();
        const savedOk = saveAndRender();
        if (clearedOk && savedOk) {
            showToast('入力をリセットしました', { onUndo: restoreUndoState });
        } else if (!clearedOk && savedOk) {
            showToast('保存データの消去に失敗しました（現在の表示は初期化されました）');
        }
    }

    function showToast(msg, options = {}) {
        if (!toastEl) return;
        toastEl.textContent = '';
        const textSpan = document.createElement('span');
        textSpan.textContent = msg;
        toastEl.appendChild(textSpan);

        if (typeof options.onUndo === 'function') {
            const undoBtn = document.createElement('button');
            undoBtn.type = 'button';
            undoBtn.className = 'toast-undo-btn';
            undoBtn.textContent = '元に戻す';
            undoBtn.addEventListener('click', () => {
                if (toastTimer !== null) {
                    clearTimeout(toastTimer);
                    toastTimer = null;
                }
                toastEl.classList.remove('show');
                options.onUndo();
            });
            toastEl.appendChild(undoBtn);
        }

        toastEl.classList.add('show');
        if (toastTimer !== null) {
            clearTimeout(toastTimer);
        }
        const duration = typeof options.onUndo === 'function' ? 5000 : 2800;
        toastTimer = setTimeout(() => {
            toastEl.classList.remove('show');
            toastTimer = null;
        }, duration);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})(typeof window !== 'undefined' ? window : globalThis);
