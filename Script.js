// ===================================================================
// == VILLA INSPECTIE SYSTEEM - V5.2 (ULTIMATE FAILSAFE & UI)     ==
// ===================================================================

// --- DE DATABASE ---
let DB = {};
const DB_KEY = 'villaAppDatabase_v30_final'; 
let syncTimeout; // Timer for debouncing cloud sync

// Globale variabelen
let modalData = {};
let portalPhotos = [];
let currentWorklist = [];
let historyCheckTimeout;
let villaDetailSortState = {};
let werkoverzichtSortState = { date: 'desc' };

// Standaard data voor een schone installatie
const defaultData = {
    settings: {
        apiKey: "", 
        parkName: "Landal Berger Duinen",
        pincode: "0000",
        jsonBinMasterKey: "",
        jsonBinBinId: "",
        imgbbCredentialNotes: "",
        jsonBinCredentialNotes: "",
        parkLogo: "",
        lastBackupTimestamp: null,
        lastCloudSync: null
    },
    villas: [],
    owners: [],
    contractors: [ { id: 'CON-INT', companyName: 'Interne Dienst', type: 'Intern', specialization: 'Algemeen' } ],
    inspections: [],
    materials: []
};

// --- DATA FUNCTIES ---
async function loadDatabase() {
    showLoader('Database laden...');
    const localData = localStorage.getItem(DB_KEY);
    DB = localData ? JSON.parse(localData) : JSON.parse(JSON.stringify(defaultData));
    
    // Altijd de interne backup bijwerken bij het laden
    localStorage.setItem(`${DB_KEY}_backup`, JSON.stringify(DB));

    const { jsonBinMasterKey, jsonBinBinId } = DB.settings;
    if (jsonBinMasterKey && jsonBinBinId) {
        showLoader('Synchroniseren met cloud...');
        const cloudData = await fetchDataFromCloud();
        if (cloudData) {
            DB = cloudData;
            saveDatabaseLocal(); // Sla de nieuwste cloudversie lokaal op
            showToast('Data succesvol gesynchroniseerd vanuit de cloud!', 'success');
        }
    }
    
    // Data migratie & validatie
    if (!DB.settings) DB.settings = JSON.parse(JSON.stringify(defaultData.settings));
    if (!DB.settings.lastBackupTimestamp) DB.settings.lastBackupTimestamp = null;
    if (!DB.settings.lastCloudSync) DB.settings.lastCloudSync = null;

    DB.inspections.forEach(i => {
        if (!i.photos) i.photos = { before: [], after: [] };
    });
    
    hideLoader();
}

function saveDatabaseLocal() {
    localStorage.setItem(DB_KEY, JSON.stringify(DB));
}

function saveDatabase() {
    saveDatabaseLocal(); // Sla altijd direct lokaal op voor snelheid

    clearTimeout(syncTimeout);
    syncTimeout = setTimeout(() => {
        syncDataToCloud();
    }, 1500); // Wacht 1.5s na de laatste wijziging voor de upload
}

// --- CLOUD SYNC FUNCTIES (JSONBin.io) ---
async function fetchDataFromCloud() {
    const { jsonBinMasterKey, jsonBinBinId } = DB.settings;
    if (!jsonBinMasterKey || !jsonBinBinId) return null;

    try {
        const response = await fetch(`https://api.jsonbin.io/v3/b/${jsonBinBinId}/latest`, {
            method: 'GET',
            headers: { 'X-Master-Key': jsonBinMasterKey }
        });
        if (!response.ok) {
            throw new Error(`Cloud service gaf foutcode: ${response.status}`);
        }
        const data = await response.json();
        return data.record;
    } catch (error) {
        console.error("Ophalen vanuit cloud mislukt:", error);
        showToast("Kon niet synchroniseren met de cloud.", "error");
        return null;
    }
}

async function syncDataToCloud() {
    // LEES DE SLEUTELS DIRECT UIT DE DATABASE OM ZEKER TE ZIJN DAT ZE ACTUEEL ZIJN
    const { jsonBinMasterKey, jsonBinBinId } = DB.settings;
    
    if (!jsonBinMasterKey || !jsonBinBinId) {
        updateBackupStatusIndicator();
        return;
    }

    const indicator = document.getElementById('backup-status-indicator');
    if (indicator) indicator.innerHTML = `<span class="warn"><i class="fa-solid fa-cloud-arrow-up"></i> Synchroniseren...</span>`;

    try {
        const response = await fetch(`https://api.jsonbin.io/v3/b/${jsonBinBinId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Master-Key': jsonBinMasterKey,
                // VOEG DE VEREISTE VERSIE-HEADER TOE VOOR VERBETERDE COMPATIBILITEIT
                'X-Bin-Versioning': 'false' 
            },
            body: JSON.stringify(DB)
        });

        if (!response.ok) {
            // PROBEER DE ERROR BODY TE LEZEN VOOR MEER DETAILS
            const errorBody = await response.json();
            console.error("Cloud service error details:", errorBody);
            throw new Error(`Cloud service gaf foutcode: ${response.status} - ${errorBody.message || 'Onbekende fout'}`);
        }

        const data = await response.json();

        DB.settings.lastCloudSync = new Date().toISOString();
        saveDatabaseLocal(); // Sla de nieuwe sync tijd lokaal op
        console.log("Sync naar cloud succesvol.", data);
        updateBackupStatusIndicator();
        // VOEG EEN EXPLICIETE SUCCESMELDING TOE
        showToast("Cloud synchronisatie succesvol!", "success");

    } catch (error) {
        console.error("Synchroniseren naar cloud mislukt:", error);
        showToast("Cloud synchronisatie mislukt! Controleer de console.", "error");
        if (indicator) indicator.innerHTML = `<span class="error"><i class="fa-solid fa-cloud-slash"></i> Sync Mislukt</span>`;
    }
}

// --- APP INITIALISATIE ---
document.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const workOrderId = urlParams.get('bon');

    if (workOrderId) {
        document.body.classList.add('feedback-portal-body');
        document.getElementById('app').style.display = 'none';
        await loadDatabase(); // Wacht op het laden
        renderFeedbackPortal(workOrderId);
        hideLoader();
    } else {
        await loadDatabase(); // Wacht op het laden
        document.getElementById('app').style.display = 'block';
        updateParkNameHeader();
        loadDashboard();
        updateDateHeader();
        updateBackupStatusIndicator();
        setupEventListeners();
        hideLoader();
    }
});

function setupEventListeners() {
    document.querySelector('nav').addEventListener('click', (e) => {
        if (e.target.matches('.nav-btn')) {
            const pageId = e.target.dataset.page;
            if (pageId === 'page-instellingen') { openPinModal(); } else { showPage(pageId); }
        }
    });
    document.getElementById('search-bar').addEventListener('keyup', loadDashboard);
    document.body.addEventListener('click', handleGlobalClick);
    document.getElementById('csv-upload-villas').addEventListener('change', (e) => handleFileUpload(e, 'villaOwner'));
    document.getElementById('csv-upload-contractors').addEventListener('change', (e) => handleFileUpload(e, 'contractor'));
    document.getElementById('backup-upload-input').addEventListener('change', (e) => handleExcelImport(e));
    document.getElementById('photo-upload-input').addEventListener('change', handlePhotoUpload);
    document.getElementById('logo-upload-input').addEventListener('change', handleLogoUpload);

    document.getElementById('photo-overlay').addEventListener('click', () => {
        const overlay = document.getElementById('photo-overlay');
        overlay.classList.add('hidden');
        overlay.innerHTML = '';
    });
    document.addEventListener('submit', function(e) { 
        if (e.target.id === 'log-material-form') { 
            e.preventDefault(); 
            const villaNr = parseInt(e.target.dataset.villaNr); 
            const quantity = document.getElementById('mat-quantity').value; 
            const description = document.getElementById('mat-desc').value; 
            DB.materials.push({ id: `MAT-${Date.now()}`, villaNr, date: new Date().toISOString().split('T')[0], quantity: quantity, description: description, status: 'Te verwerken' }); 
            saveDatabase(); 
            showVillaDetail(villaNr, document.getElementById('back-button').dataset.origin, 'tab-taken'); 
            showToast('Materiaal succesvol gelogd!', 'success'); 
        } 
    });
    document.addEventListener('change', e => { 
        if (e.target.matches('select.item-status')) { 
            updateInspectionStatus(e.target.dataset.id, e.target.value); 
        } 
    });
    
    const backToTopBtn = document.getElementById('back-to-top-btn');
    window.addEventListener('scroll', () => {
        if (window.scrollY > 300) {
            backToTopBtn.classList.add('visible');
            backToTopBtn.classList.remove('hidden');
        } else {
            backToTopBtn.classList.remove('visible');
            backToTopBtn.classList.add('hidden');
        }
    });
    backToTopBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
}

function handleGlobalClick(e) {
    const target = e.target; 
    const closest = (selector) => target.closest(selector);

    if (closest('#back-button')) { showPage(closest('#back-button').dataset.origin); return; }
    if (closest('#open-werkoverzicht-btn')) { showPage('page-werkoverzicht'); return; }
    if (closest('.tile-content')) { showVillaDetail(parseInt(closest('.tile-content').dataset.villaNr), 'page-dashboard'); return; }
    if (closest('.work-list-item-main > span')) { showVillaDetail(parseInt(closest('.work-list-item-main').dataset.villaNr), 'page-werkoverzicht'); return; }
    
    const inspectionHeader = closest('.collapsible-header');
    if (inspectionHeader && !closest('.photo-indicator') && !closest('.edit-description-btn')) { 
        inspectionHeader.parentElement.classList.toggle('open'); 
        return; 
    }
    
    const dossierSectionHeader = closest('.dossier-section-header');
    if(dossierSectionHeader && !closest('.sort-controls') && !closest('.dossier-section-actions')) {
        dossierSectionHeader.parentElement.classList.toggle('open');
        return;
    }
    
    if (closest('.close-btn') || target.id === 'modal-container') { closeModal(); return; }
    if (closest('#add-new-defect-btn') || closest('.btn-add-defect')) { 
        const villaNr = closest('#add-new-defect-btn')?.dataset.villaNr || closest('.btn-add-defect')?.dataset.villaNr;
        openActionModal({ villaNr: parseInt(villaNr) }); return; 
    }
    if (closest('#add-owner-btn')) { openOwnerModal(); return; }
    if (closest('#add-contractor-btn')) { openContractorModal(); return; }
    
    if (closest('.dossier-tab-btn')) {
        const tabButton = closest('.dossier-tab-btn');
        const targetPanelId = tabButton.dataset.tab;
        document.querySelectorAll('.dossier-tab-btn').forEach(btn => btn.classList.remove('active'));
        tabButton.classList.add('active');
        document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.remove('active'));
        document.getElementById(targetPanelId).classList.add('active');
        if (tabButton.dataset.focus) {
            document.querySelector(tabButton.dataset.focus)?.focus();
        }
        return;
    }
    
    if(closest('.mark-all-materials-processed-btn')) {
        const villaNr = parseInt(closest('.mark-all-materials-processed-btn').dataset.villaNr);
        const pendingMaterials = DB.materials.filter(m => m.villaNr === villaNr && m.status === 'Te verwerken');
        if (pendingMaterials.length > 0) {
            openConfirmModal(`Alle ${pendingMaterials.length} materiaalitems voor Villa ${villaNr} als verwerkt markeren?`, () => {
                pendingMaterials.forEach(m => m.status = 'Verwerkt');
                saveDatabase();
                showToast('Alle items zijn verwerkt.', 'success');
                showVillaDetail(villaNr, document.getElementById('back-button').dataset.origin, 'tab-taken');
            });
        }
        return;
    }

    if(closest('.stat-card[data-status-filter]')) {
        const filter = closest('.stat-card[data-status-filter]').dataset.statusFilter;
        showPage('page-werkoverzicht');
        document.getElementById('filter-type').value = 'gebreken';
        document.getElementById('filter-villa').value = 'alles';
        document.getElementById('filter-periode').value = 'alles';
        document.getElementById('filter-priority').value = 'alles';
        document.getElementById('filter-contractor').value = 'alles';
        
        if (filter === 'Hoge Prio Open') {
            document.getElementById('filter-status').value = 'alles';
            document.getElementById('filter-priority').value = 'Hoog';
        } else {
            document.getElementById('filter-status').value = filter;
            document.getElementById('filter-priority').value = 'alles';
        }
        renderWerkoverzichtList();
        return;
    }
    
    const photoIndicator = closest('.photo-indicator.active');
    if (photoIndicator) {
        e.stopPropagation();
        const inspectionId = photoIndicator.dataset.inspectionId;
        const photoType = photoIndicator.dataset.phototype;
        const inspection = DB.inspections.find(i => i.id === inspectionId);
        if (inspection && inspection.photos) {
            const photos = (photoType === 'before') ? inspection.photos.before : inspection.photos.after;
            if (photos && photos.length > 0) {
                openPhotoOverlay(photos[0]);
            }
        }
        return;
    }

    if(closest('.generate-work-order-btn')) { generateWorkOrderPDF(closest('.generate-work-order-btn').dataset.id); return; }
    if(closest('.approve-task-btn')) { 
        const inspection = DB.inspections.find(i => i.id === closest('.approve-task-btn').dataset.id);
        inspection.status = 'Afgerond';
        saveDatabase();
        showToast('Taak goedgekeurd en gearchiveerd!', 'success');
        if(document.getElementById('page-villa-detail').classList.contains('active')) { showVillaDetail(inspection.villaNr, document.getElementById('back-button').dataset.origin, document.querySelector('.dossier-tab-btn.active').dataset.tab); } else { renderWerkoverzichtList(); }
        return;
    }
    if(closest('.reject-task-btn')) { openRejectModal(closest('.reject-task-btn').dataset.id); return; }
    if(closest('.add-manager-note-btn')) { openManagerNoteModal(closest('.add-manager-note-btn').dataset.id); return; }

    if (closest('.edit-villa-btn')) { e.stopPropagation(); openVillaModal(DB.villas.find(v => v.nr === parseInt(closest('.beheer-card').dataset.id))); return; }
    if (closest('.edit-owner-btn')) { e.stopPropagation(); openOwnerModal(DB.owners.find(o => o.id === closest('.beheer-card').dataset.id)); return; }
    if (closest('.edit-contractor-btn')) { e.stopPropagation(); openContractorModal(DB.contractors.find(c => c.id === closest('.beheer-card').dataset.id)); return; }
    if (closest('.delete-owner-btn')) { e.stopPropagation(); openDeleteConfirmModal('owner', closest('.beheer-card').dataset.id); return; }
    if (closest('.delete-contractor-btn')) { e.stopPropagation(); openDeleteConfirmModal('contractor', closest('.beheer-card').dataset.id); return; }
    
    if (closest('.work-order-contractor-btn')) { 
        e.stopPropagation(); 
        const contractorId = closest('.work-order-contractor-btn').dataset.id;
        const contractor = DB.contractors.find(c => c.id === contractorId);
        if (contractor) {
            generateExternalWorkOrderPDF(contractor, true);
        }
        return;
    }

    const card = closest('.beheer-card.clickable');
    if (card && !closest('.beheer-card-actions')) {
        openQuickViewModal(card.dataset.type, card.dataset.id);
        return;
    }
    
    const quickViewLink = closest('[data-quickview-id]');
    if(quickViewLink){
        e.preventDefault();
        e.stopPropagation();
        const { quickviewType, quickviewId } = quickViewLink.dataset;
        openQuickViewModal(quickviewType, quickviewId);
        return;
    }

    const photoThumbnail = closest('.photo-thumbnail.clickable');
    if(photoThumbnail) {
        openPhotoOverlay(photoThumbnail.dataset.fullImageUrl);
        return;
    }
    
    const sortControl = closest('.sort-control');
    if(sortControl) {
        if(sortControl.dataset.list) {
            handleVillaDetailSort(sortControl.dataset.list, sortControl.dataset.sort, sortControl);
        } else {
            handleWerkoverzichtSort(sortControl);
        }
        return;
    }

    if (closest('#modal-save-btn')) { const form = document.getElementById('modal-form'); if(form.onsubmit && form.onsubmit() === false) return; if (form.checkValidity()) form.dispatchEvent(new Event('submit', {cancelable: true, bubbles: true})); else form.reportValidity(); return; }
    if (closest('.set-status-btn')) { updateInspectionStatus(closest('.set-status-btn').dataset.id, closest('.set-status-btn').dataset.status); return; }
    if (closest('.toggle-processed-btn')) { 
        const materialId = closest('.toggle-processed-btn').dataset.id; 
        const material = DB.materials.find(m => m.id === materialId); 
        updateMaterialStatus(materialId, material.status === 'Verwerkt' ? 'Te verwerken' : 'Verwerkt'); 
        return;
    }
    if (closest('#reset-filters-btn')) { document.querySelectorAll('#page-werkoverzicht select').forEach(sel => sel.selectedIndex = 0); renderWerkoverzichtList(); return; }
    if (closest('.edit-description-btn')) { e.stopPropagation(); openActionModal({ inspectionId: closest('.edit-description-btn').dataset.id }); return; }
    
    if (closest('#download-excel-backup-btn')) { downloadExcelBackup(); return; }
    if (closest('#import-backup-btn')) { document.getElementById('backup-upload-input').click(); return; }
    if (closest('#restore-internal-backup-btn')) { restoreInternalBackup(); return; }
    if (closest('#reset-app-btn')) { openResetAppModal(); return; }
    if (closest('#download-villa-report-btn')) { generateVillaReportPDF(parseInt(closest('#download-villa-report-btn').dataset.villaNr)); return; }
    if (closest('#upload-logo-btn')) { document.getElementById('logo-upload-input').click(); return; }
    if (closest('#remove-logo-btn')) { removeParkLogo(); return; }
}

function showPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    
    const page = document.getElementById(pageId);
    if(page) page.classList.add('active');
    
    let activeNav = pageId;
    if (pageId === 'page-werkoverzicht' || pageId === 'page-villa-detail') {
        activeNav = 'page-dashboard';
    }
    
    const navBtn = document.querySelector(`.nav-btn[data-page="${activeNav}"]`);
    if(navBtn) navBtn.classList.add('active');

    document.getElementById('search-container').style.display = (pageId === 'page-dashboard') ? 'block' : 'none';
    
    switch(pageId) {
        case 'page-dashboard': loadDashboard(); break;
        case 'page-werkoverzicht': loadWerkoverzichtPage(); break;
        case 'page-beheer': loadBeheerPage(); break;
        case 'page-instellingen': loadInstellingenPage(); break;
    }
}

function loadDashboard() {
    const statsContainer = document.getElementById('dashboard-stats');
    const inspectionsToControlCount = DB.inspections.filter(i => i.status === 'Te Controleren').length;
    const highPrioOpenCount = DB.inspections.filter(i => i.priority === 'Hoog' && i.status !== 'Afgerond').length;
    const openInspectionsCount = DB.inspections.filter(i => i.status === 'Open').length;

    statsContainer.innerHTML = `
        <div class="stat-card stat-control" data-status-filter="Te Controleren"><i class="fa-solid fa-eye"></i><div class="stat-info"><span>${inspectionsToControlCount}</span><p>Te Controleren</p></div></div>
        <div class="stat-card stat-prio" data-status-filter="Hoge Prio Open"><i class="fa-solid fa-triangle-exclamation"></i><div class="stat-info"><span>${highPrioOpenCount}</span><p>Open Hoge Prioriteit</p></div></div>
        <div class="stat-card stat-new" data-status-filter="Open"><i class="fa-solid fa-inbox"></i><div class="stat-info"><span>${openInspectionsCount}</span><p>Nieuwe Meldingen</p></div></div>`;
    
    const grid = document.getElementById('dashboard-grid');
    const searchTerm = document.getElementById('search-bar').value.toLowerCase();
    grid.innerHTML = '';
    const filteredVillas = DB.villas.filter(v => {
        const owner = DB.owners.find(o => o.id === v.ownerId);
        const ownerName = owner ? owner.name.toLowerCase() : '';
        return v.nr.toString().includes(searchTerm) || ownerName.includes(searchTerm);
    });
    if (filteredVillas.length === 0) { grid.innerHTML = `<div class="empty-state-container"><i class="fa-solid fa-house-circle-xmark" style="color:var(--text-light)"></i><h4>Geen villa's gevonden</h4><p>Pas uw zoekterm aan of voeg villa's toe via de Beheer pagina.</p></div>`; return; }
    filteredVillas.sort((a, b) => a.nr - b.nr).forEach(villa => {
        const owner = DB.owners.find(o => o.id === villa.ownerId);
        const inspections = DB.inspections.filter(i => i.villaNr === villa.nr && i.status !== 'Afgerond');
        const openCount = inspections.length;
        const highPrioCount = inspections.filter(i => i.priority === 'Hoog').length;
        let colorClass = 'tile-green', defectText = 'Geen openstaande gebreken';
        if (highPrioCount > 0) { colorClass = 'tile-red'; defectText = `${openCount} openstaand gebrek (incl. Hoge Prioriteit!)`; }
        else if (openCount > 0) { colorClass = 'tile-orange'; defectText = `${openCount} openstaande gebreken`; }
        grid.innerHTML += `<div class="villa-tile ${colorClass}"><div class="tile-content" data-villa-nr="${villa.nr}"><h2>Villa ${villa.nr}</h2><p>${villa.type} - ${owner ? owner.name : 'Geen eigenaar'}</p><p class="tile-defects">${defectText}</p></div><button class="btn btn-add-defect" data-villa-nr="${villa.nr}"><i class="fa-solid fa-plus"></i> Nieuwe Actie</button></div>`;
    });
}

// --- VILLA DETAIL PAGINA ---
function showVillaDetail(villaNr, originPage = 'page-dashboard', activeTabId = 'tab-cockpit') {
    villaDetailSortState = {}; 
    const villa = DB.villas.find(v => v.nr === villaNr);
    if (!villa) { showToast(`Villa ${villaNr} niet gevonden.`, 'error'); return; }

    const pageContainer = document.getElementById('page-villa-detail');
    
    const backButtonText = originPage === 'page-werkoverzicht' ? 'Terug naar Werkoverzicht' : 'Terug naar Dashboard';
    
    pageContainer.innerHTML = `
        <div class="page-header">
            <button class="btn btn-secondary" id="back-button" data-origin="${originPage}"><i class="fa-solid fa-arrow-left"></i> ${backButtonText}</button>
            <div class="btn-group">
                <button class="btn btn-secondary" id="download-villa-report-btn" data-villa-nr="${villaNr}"><i class="fa-solid fa-file-pdf"></i> Genereer Eigenaarsrapport</button>
            </div>
        </div>
        
        <div class="dossier-context-header">
            <h2>Villa ${villa.nr}</h2>
            <p>Type: ${villa.type}</p>
        </div>

        <div class="dossier-tabs">
            <button class="dossier-tab-btn" data-tab="tab-cockpit">Cockpit</button>
            <button class="dossier-tab-btn" data-tab="tab-taken">Actieve Taken & Materiaal</button>
            <button class="dossier-tab-btn" data-tab="tab-history">Historie & Archief</button>
        </div>
        <div class="dossier-content">
            <div id="tab-cockpit" class="tab-panel">${renderCockpitTab(villa)}</div>
            <div id="tab-taken" class="tab-panel">${renderTasksTab(villa)}</div>
            <div id="tab-history" class="tab-panel">${renderHistoryTab(villa)}</div>
        </div>
    `; 

    // Activeer de juiste tab
    document.querySelector(`.dossier-tab-btn[data-tab="${activeTabId}"]`).classList.add('active');
    document.getElementById(activeTabId).classList.add('active');

    showPage('page-villa-detail');
}

function renderCockpitTab(villa) {
    const owner = DB.owners.find(o => o.id === villa.ownerId);
    const activeInspectionsCount = DB.inspections.filter(i => i.villaNr === villa.nr && i.status !== 'Afgerond').length;
    const pendingMaterialsCount = DB.materials.filter(m => m.villaNr === villa.nr && m.status === 'Te verwerken').length;

    return `
        <div class="cockpit-grid">
            <div class="cockpit-card">
                <h3><i class="fa-solid fa-user-tie"></i> Eigenaar &amp; Villa Info</h3>
                <div class="info-grid">
                    <strong>Eigenaar:</strong> <span>${owner ? owner.name : 'N.v.t.'}</span>
                    ${owner ? `<strong>Telefoon:</strong> <a href="tel:${owner.phone}">${owner.phone}</a>` : ''}
                    ${owner ? `<strong>Email:</strong> <a href="mailto:${owner.email}">${owner.email}</a>` : ''}
                </div>
                ${villa.notes ? `<div class="extra-villa-info"><strong>Extra Info:</strong>\n${villa.notes}</div>` : ''}
            </div>
             <div class="cockpit-card">
                <h3><i class="fa-solid fa-chart-simple"></i> Status & Acties</h3>
                <div class="info-grid">
                    <strong>Actieve Gebreken:</strong> <span>${activeInspectionsCount}</span>
                    <strong>Te Verwerken Materiaal:</strong> <span>${pendingMaterialsCount}</span>
                </div>
                <div class="cockpit-actions">
                    <button class="btn btn-primary" id="add-new-defect-btn" data-villa-nr="${villa.nr}"><i class="fa-solid fa-plus"></i> Nieuw Gebrek</button>
                    <button class="btn btn-primary" id="log-material-cockpit-btn"><i class="fa-solid fa-wrench"></i> Materiaal Loggen</button>
                </div>
            </div>
        </div>
    `;
}

function renderTasksTab(villa) {
    const activeInspections = DB.inspections.filter(i => i.villaNr === villa.nr && i.status !== 'Afgerond');
    const pendingMaterials = DB.materials.filter(m => m.villaNr === villa.nr && m.status === 'Te verwerken');
    
    return `
        <div id="active-inspections-section" class="dossier-section open">
             <div class="dossier-section-header">
                <h3>Actieve Gebreken <span class="item-count">${activeInspections.length}</span></h3>
                <div class="sort-controls">
                    <i class="fa-solid fa-arrow-down-9-1 sort-control" data-list="active-inspections-list" data-sort="date" title="Sorteer op datum"></i>
                    <i class="fa-solid fa-filter sort-control" data-list="active-inspections-list" data-sort="status" title="Sorteer op status"></i>
                </div>
            </div>
            <div class="dossier-section-content" id="active-inspections-list">
                ${renderSortedInspections('active-inspections-list', activeInspections)}
            </div>
        </div>

        <div class="section-container">
            <h3>Materiaal Loggen</h3>
            <form id="log-material-form" class="form-inline" data-villa-nr="${villa.nr}">
                <div class="form-group quantity"><label for="mat-quantity">Aantal</label><input type="number" id="mat-quantity" value="1" required></div>
                <div class="form-group"><label for="mat-desc">Omschrijving</label><input type="text" id="mat-desc" required></div>
                <button type="submit" class="btn btn-primary">Log Materiaal</button>
            </form>
        </div>
        
        <div id="pending-materials-section" class="dossier-section open">
            <div class="dossier-section-header">
                <h3>Te Verwerken Materiaal <span class="item-count">${pendingMaterials.length}</span></h3>
                <div class="dossier-section-actions" style="display: flex; align-items: center; gap: 1rem;">
                    ${pendingMaterials.length > 0 ? `<button class="btn btn-secondary mark-all-materials-processed-btn" data-villa-nr="${villa.nr}">Alles Verwerken</button>` : ''}
                    <div class="sort-controls">
                        <i class="fa-solid fa-arrow-down-9-1 sort-control" data-list="pending-materials-list" data-sort="date" title="Sorteer op datum"></i>
                    </div>
                </div>
            </div>
            <div class="dossier-section-content" id="pending-materials-list">
                 ${renderSortedMaterials('pending-materials-list', pendingMaterials)}
            </div>
        </div>
    `;
}

function renderHistoryTab(villa) {
    const completedInspections = DB.inspections.filter(i => i.villaNr === villa.nr && i.status === 'Afgerond');
    const processedMaterials = DB.materials.filter(m => m.villaNr === villa.nr && m.status === 'Verwerkt');

    return `
        <div class="dossier-section">
            <div class="dossier-section-header">
                <h3>Afgeronde Gebreken <span class="item-count">${completedInspections.length}</span></h3>
                 <div class="sort-controls">
                    <i class="fa-solid fa-arrow-down-9-1 sort-control" data-list="completed-inspections-list" data-sort="date" title="Sorteer op datum"></i>
                </div>
            </div>
            <div class="dossier-section-content" id="completed-inspections-list">
                ${renderSortedInspections('completed-inspections-list', completedInspections)}
            </div>
        </div>

        <div class="dossier-section">
            <div class="dossier-section-header">
                <h3>Verwerkt Materiaal <span class="item-count">${processedMaterials.length}</span></h3>
                 <div class="sort-controls">
                    <i class="fa-solid fa-arrow-down-9-1 sort-control" data-list="processed-materials-list" data-sort="date" title="Sorteer op datum"></i>
                </div>
            </div>
            <div class="dossier-section-content" id="processed-materials-list">
                ${renderSortedMaterials('processed-materials-list', processedMaterials)}
            </div>
        </div>
    `;
}

function renderInspectionItemHTML(item) {
    const contractor = DB.contractors.find(c => c.id === item.contractorId);
    let photoHTML = '';
    const beforePhotos = (item.photos && item.photos.before) || [];
    const afterPhotos = (item.photos && item.photos.after) || [];

    if (beforePhotos.length > 0 || afterPhotos.length > 0) {
        const renderThumbnails = (urls) => urls.map(url => 
            `<div class="photo-thumbnail clickable" style="background-image: url('${url}')" data-full-image-url="${url}"></div>`
        ).join('');
        photoHTML = `
            <div class="photo-evidence-grid">
                <div><h4>Situatie Voor</h4><div class="photo-gallery-grid">${beforePhotos.length > 0 ? renderThumbnails(beforePhotos) : '<span>-</span>'}</div></div>
                <div><h4>Situatie Na</h4><div class="photo-gallery-grid">${afterPhotos.length > 0 ? renderThumbnails(afterPhotos) : '<span>-</span>'}</div></div>
            </div>`;
    }

    let notesHTML = '';
    if(item.contractorNotes) notesHTML += `<p><strong>Notities aannemer:</strong> ${item.contractorNotes}</p>`;
    if(item.managerNotes) notesHTML += `<p><strong>Interne notities:</strong> ${item.managerNotes}</p>`;
    
    let actionsHTML = '';
    if (item.status === 'Te Controleren') {
        actionsHTML = `
        <div class="control-action-bar">
            <button class="btn btn-approve approve-task-btn" data-id="${item.id}"><i class="fa-solid fa-check"></i> Akkoord & Archiveren</button>
            <button class="btn btn-danger reject-task-btn" data-id="${item.id}"><i class="fa-solid fa-xmark"></i> Afkeuren</button>
            <button class="btn btn-secondary add-manager-note-btn" data-id="${item.id}"><i class="fa-solid fa-comment"></i> Notitie</button>
        </div>`;
    } else if (item.status !== 'Afgerond') {
        actionsHTML = `<div class="inspection-item-actions"><button class="btn btn-secondary generate-work-order-btn" data-id="${item.id}"><i class="fa-solid fa-file-pdf"></i> Werkbon</button></div>`;
    }
    
    const photoIndicatorsHTML = `
        <span class="photo-indicators">
            <i class="fa-solid fa-camera photo-indicator ${beforePhotos.length > 0 ? 'active' : ''}" title="Situatie Voor" data-phototype="before" data-inspection-id="${item.id}"></i>
            <i class="fa-solid fa-image photo-indicator ${afterPhotos.length > 0 ? 'active' : ''}" title="Situatie Na" data-phototype="after" data-inspection-id="${item.id}"></i>
        </span>
    `;

    return `
        <div class="inspection-item" data-id="${item.id}" data-search-text="${(item.description + (contractor ? contractor.companyName : '')).toLowerCase()}">
            <div class="collapsible-header">
                <div class="collapsible-header-main">
                    <i class="fa-solid fa-triangle-exclamation priority-icon priority-${item.priority}"></i>
                    <strong>${item.description}</strong>
                    <br>
                    <small>${new Date(item.date).toLocaleDateString()} - Toegewezen aan: ${contractor ? contractor.companyName : 'Onbekend'}</small>
                </div>
                <div class="work-list-item-controls">
                    ${photoIndicatorsHTML}
                    <button class="edit-description-btn" data-id="${item.id}" title="Bewerk omschrijving"><i class="fa-solid fa-pencil"></i></button>
                    <span class="item-status status-${item.status.replace(/ /g, '-')}">${item.status}</span>
                </div>
            </div>
            <div class="collapsible-content">${photoHTML}${notesHTML}${actionsHTML}</div>
        </div>`;
}

function renderMaterialLogItemHTML(item) {
    const isProcessed = item.status === 'Verwerkt';
    return `
        <div class="material-log-item ${isProcessed ? 'processed' : ''}">
            <span>${new Date(item.date).toLocaleDateString()}: <strong>${item.quantity}x ${item.description}</strong></span>
            ${!isProcessed ? `<button class="btn btn-secondary mark-material-processed-btn" data-id="${item.id}"><i class="fa-solid fa-check"></i> Verwerkt</button>` : ''}
        </div>
    `;
}

function loadWerkoverzichtPage() {
    const page = document.getElementById('page-werkoverzicht');
    const villaOptions = DB.villas.map(v => `<option value="${v.nr}">Villa ${v.nr}</option>`).join('');
    const contractorOptions = DB.contractors.map(c => `<option value="${c.id}">${c.companyName}</option>`).join('');
    
    page.innerHTML = `
        <div class="section-container">
            <h2>Werkoverzicht</h2>
            <div class="filter-bar">
                <div class="filter-group"><label>Filter Type</label><select id="filter-type"><option value="alles">Alle Acties</option><option value="gebreken">Alleen Gebreken</option><option value="materialen">Alleen Materialen</option></select></div>
                <div class="filter-group"><label>Filter Villa</label><select id="filter-villa"><option value="alles">Alle Villa's</option>${villaOptions}</select></div>
                <div class="filter-group"><label>Filter Periode</label><select id="filter-periode"><option value="alles">Alle Datums</option><option value="7">Afgelopen 7 dagen</option><option value="30">Afgelopen 30 dagen</option><option value="365">Dit Kalenderjaar</option></select></div>
                <div class="filter-group"><label>Filter Prioriteit</label><select id="filter-priority"><option value="alles">Alle Prioriteiten</option><option value="Hoog">Hoog</option><option value="Normaal">Normaal</option><option value="Laag">Laag</option></select></div>
                <div class="filter-group"><label>Filter Status</label><select id="filter-status"></select></div>
                <div class="filter-group" id="filter-group-contractor"><label>Filter Aannemer</label><select id="filter-contractor"><option value="alles">Alle Aannemers</option>${contractorOptions}</select></div>
            </div>
            <div id="filter-tags-container"></div>
            <div class="filter-bar-footer">
                <span id="work-list-counter"></span>
                <div id="work-list-actions">
                    <i class="fa-solid fa-arrow-down-9-1 sort-control" title="Sorteer op datum"></i>
                    <button class="btn" id="download-worklist-btn"><i class="fa-solid fa-file-pdf"></i> Download Werklijst</button>
                </div>
            </div>
        </div>
        <div id="werkoverzicht-list"></div>`;
    
    document.querySelectorAll('#page-werkoverzicht select').forEach(sel => sel.addEventListener('change', renderWerkoverzichtList));
    
    const typeSelect = document.getElementById('filter-type');
    const statusSelect = document.getElementById('filter-status');
    updateStatusOptions(typeSelect, statusSelect);
    
    renderWerkoverzichtList();
}

function updateStatusOptions(typeSelect, statusSelect) {
    const type = typeSelect.value;
    const currentStatus = statusSelect.value;
    
    if (type === 'gebreken') {
        statusSelect.innerHTML = `<option value="alles">Alle Statussen</option><option value="Open">Open</option><option value="In Behandeling">In Behandeling</option><option value="Te Controleren">Te Controleren</option><option value="Afgerond">Afgerond</option>`;
    } else if (type === 'materialen') {
        statusSelect.innerHTML = `<option value="alles">Alle Statussen</option><option value="Te verwerken">Te verwerken</option><option value="Verwerkt">Verwerkt</option>`;
    } else {
        statusSelect.innerHTML = `
            <option value="alles">Alle Statussen</option>
            <optgroup label="Gebrek Status">
                <option value="Open">Open</option>
                <option value="In Behandeling">In Behandeling</option>
                <option value="Te Controleren">Te Controleren</option>
                <option value="Afgerond">Afgerond</option>
            </optgroup>
            <optgroup label="Materiaal Status">
                <option value="Te verwerken">Te verwerken</option>
                <option value="Verwerkt">Verwerkt</option>
            </optgroup>
        `;
    }
    const newOptions = Array.from(statusSelect.options).map(opt => opt.value);
    if (newOptions.includes(currentStatus)) {
        statusSelect.value = currentStatus;
    } else {
        statusSelect.value = 'alles';
    }
}

function renderWerkoverzichtList() {
    const typeSelect = document.getElementById('filter-type');
    const statusSelect = document.getElementById('filter-status');
    
    updateStatusOptions(typeSelect, statusSelect);
    renderFilterTags();
    
    const listContainer = document.getElementById('werkoverzicht-list');
    const villa = document.getElementById('filter-villa').value;
    const periode = document.getElementById('filter-periode').value;
    const priority = document.getElementById('filter-priority').value;
    const contractorSelect = document.getElementById('filter-contractor');
    const counter = document.getElementById('work-list-counter');
    const priorityGroup = document.getElementById('filter-priority').parentElement;
    
    const contractor = contractorSelect.value;
    const selectedContractor = DB.contractors.find(c => c.id === contractor);
    
    if (selectedContractor && selectedContractor.type === 'Extern' && typeSelect.value === 'materialen') {
        typeSelect.value = 'gebreken';
    }
    const type = typeSelect.value;
    
    priorityGroup.style.display = (type === 'materialen') ? 'none' : 'flex';
    
    let status = statusSelect.value;
    
    let combinedList = [];
    if (type === 'alles' || type === 'gebreken') {
        DB.inspections.forEach(i => combinedList.push({ ...i, itemType: 'gebrek' }));
    }
    if (type === 'alles' || type === 'materialen') {
        if (!selectedContractor || selectedContractor.type !== 'Extern') {
            DB.materials.forEach(m => combinedList.push({ ...m, itemType: 'materiaal' }));
        }
    }
    
    let filteredList = combinedList.filter(item => { 
        if (villa !== 'alles' && item.villaNr != villa) return false; 
        if (item.itemType === 'gebrek') { 
            if (priority !== 'alles' && item.priority !== priority) return false; 
            if (contractor !== 'alles' && item.contractorId !== contractor) return false; 
        } 
        if (periode !== 'alles') {
            const days = parseInt(periode);
            const itemDate = new Date(item.date);
            if (periode === '365') { 
                if (itemDate.getFullYear() !== new Date().getFullYear()) return false;
            } else { 
                const cutoffDate = new Date();
                cutoffDate.setDate(cutoffDate.getDate() - days);
                if (itemDate < cutoffDate) return false;
            }
        }
        if (status !== 'alles' && item.status !== status) return false; 
        return true; 
    });
    
    const direction = (werkoverzichtSortState.date === 'asc') ? 1 : -1;
    filteredList.sort((a, b) => direction * (new Date(b.date) - new Date(a.date)));

    currentWorklist = filteredList;

    counter.textContent = `Toont ${filteredList.length} resultaten.`;
    if (filteredList.length === 0) {
        listContainer.innerHTML = `<div class="empty-state-container"><i class="fa-solid fa-magnifying-glass" style="color:var(--text-light)"></i><h4>Geen resultaten</h4><p>Pas de filters aan om resultaten te zien.</p></div>`;
        return;
    }
    listContainer.innerHTML = filteredList.map(item => {
        if (item.itemType === 'gebrek') {
            const contractor = DB.contractors.find(c => c.id === item.contractorId);
            const beforePhotos = (item.photos && item.photos.before) || [];
            const afterPhotos = (item.photos && item.photos.after) || [];
            let actionsHTML = `<span class="item-status status-${item.status.replace(/ /g, '-')}">${item.status}</span>`;
            if (item.status === 'Te Controleren') {
                actionsHTML = `<div class="control-action-bar"><button class="btn btn-approve approve-task-btn" data-id="${item.id}"><i class="fa-solid fa-check"></i></button><button class="btn btn-danger reject-task-btn" data-id="${item.id}"><i class="fa-solid fa-xmark"></i></button></div>`;
            } else if (item.status !== 'Afgerond') {
                actionsHTML = `<select class="item-status status-${item.status.replace(/ /g, '-')}" data-id="${item.id}">${['Open', 'In Behandeling', 'Afgerond'].map(s => `<option value="${s}" ${item.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`;
            }
            const photoIndicatorsHTML = `
                <span class="photo-indicators">
                    <i class="fa-solid fa-camera photo-indicator ${beforePhotos.length > 0 ? 'active' : ''}" title="Situatie Voor" data-phototype="before" data-inspection-id="${item.id}"></i>
                    <i class="fa-solid fa-image photo-indicator ${afterPhotos.length > 0 ? 'active' : ''}" title="Situatie Na" data-phototype="after" data-inspection-id="${item.id}"></i>
                </span>`;
            return `
            <div class="work-list-item">
                <i class="fa-solid fa-triangle-exclamation item-type-icon priority-${item.priority}"></i>
                <div class="work-list-item-main" data-villa-nr="${item.villaNr}">
                    <span><strong>Villa ${item.villaNr}: ${item.description}</strong></span>
                    <br><small>${new Date(item.date).toLocaleDateString()} - Toegewezen aan: ${contractor ? contractor.companyName : 'Onbekend'}</small>
                </div>
                <div class="work-list-item-controls">
                    ${photoIndicatorsHTML}
                    <button class="edit-description-btn" data-id="${item.id}" title="Bewerk omschrijving"><i class="fa-solid fa-pencil"></i></button>
                    <div class="work-list-item-actions">${actionsHTML}</div>
                </div>
            </div>`;
        } else {
            const isProcessed = item.status === 'Verwerkt';
            let actionBtn = isProcessed 
                ? `<button class="btn btn-secondary toggle-processed-btn" data-id="${item.id}">Maak Onverwerkt</button>`
                : `<button class="btn btn-primary toggle-processed-btn" data-id="${item.id}">Markeer Verwerkt</button>`;
            
            return `
            <div class="work-list-item ${isProcessed ? 'processed' : ''}">
                <i class="fa-solid fa-wrench item-type-icon"></i>
                <div class="work-list-item-main" data-villa-nr="${item.villaNr}">
                    <span><strong>Villa ${item.villaNr}: ${item.quantity}x ${item.description}</strong></span>
                     <br><small>${new Date(item.date).toLocaleDateString()}</small>
                </div>
                <div class="work-list-item-actions">${actionBtn}</div>
            </div>`;
        }
    }).join('');
}

function renderFilterTags() {
    const container = document.getElementById('filter-tags-container');
    if (!container) return;
    container.innerHTML = '';
    
    const filters = [
        { id: 'filter-type', label: 'Type' },
        { id: 'filter-villa', label: 'Villa' },
        { id: 'filter-periode', label: 'Periode' },
        { id: 'filter-priority', label: 'Prioriteit' },
        { id: 'filter-status', label: 'Status' },
        { id: 'filter-contractor', label: 'Aannemer' },
    ];

    let activeFilters = 0;
    
    filters.forEach(filter => {
        const select = document.getElementById(filter.id);
        if (select && select.value !== 'alles') {
            activeFilters++;
            const text = select.options[select.selectedIndex].text;
            const tag = document.createElement('div');
            tag.className = 'filter-tag';
            tag.innerHTML = `<span>${filter.label}: ${text}</span><span class="filter-tag-remove" data-filter-id="${filter.id}">&times;</span>`;
            container.appendChild(tag);
        }
    });

    if (activeFilters > 1) {
        const resetButton = document.createElement('button');
        resetButton.className = 'filter-tag-reset';
        resetButton.id = 'reset-filters-btn';
        resetButton.textContent = 'Reset Alles';
        container.appendChild(resetButton);
    }
    
    container.querySelectorAll('.filter-tag-remove').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const filterId = e.target.dataset.filterId;
            const select = document.getElementById(filterId);
            if(select) {
                select.value = 'alles';
                renderWerkoverzichtList();
            }
        });
    });
}

function loadBeheerPage() {
    const page = document.getElementById('page-beheer');
    page.innerHTML = `
        <div class="section-container">
            <h2>Villa's</h2>
            ${buildBeheerSection('Villa\'s', 'villa', DB.villas.sort((a,b) => a.nr - b.nr))}
        </div>
        <div class="section-container">
            <h2>Eigenaren</h2>
            ${buildBeheerSection('Eigenaren', 'owner', DB.owners.sort((a,b) => a.name.localeCompare(b.name)))}
        </div>
         <div class="section-container">
            <h2>Aannemers</h2>
            ${buildBeheerSection('Aannemers', 'contractor', DB.contractors.sort((a,b) => a.companyName.localeCompare(b.companyName)))}
        </div>
    `;
    
    document.querySelectorAll('.beheer-search').forEach(input => {
        input.addEventListener('keyup', (e) => {
            const searchTerm = e.target.value.toLowerCase();
            const listId = e.target.dataset.list;
            document.querySelectorAll(`#${listId} .beheer-card`).forEach(card => {
                const cardText = card.dataset.searchText.toLowerCase();
                card.style.display = cardText.includes(searchTerm) ? '' : 'none';
            });
        });
    });
}

function buildBeheerSection(title, type, items) {
    const listId = `${type}-list-container`;
    const searchId = `search-${type}`;
    let itemsHTML = items.map(item => {
        let info, subInfo, searchText;
        const owner = type === 'villa' ? DB.owners.find(o => o.id === item.ownerId) : null;
        
        switch(type) {
            case 'villa':
                info = `Villa ${item.nr}`;
                subInfo = `Type: ${item.type} - ${owner ? owner.name : '<i>Geen eigenaar</i>'}`;
                searchText = `${item.nr} ${item.type} ${owner ? owner.name : ''}`;
                break;
            case 'owner':
                const villaCount = DB.villas.filter(v => v.ownerId === item.id).length;
                info = `${item.name}`;
                subInfo = (item.email ? `<a href="mailto:${item.email}" onclick="event.stopPropagation()">${item.email}</a> | ` : '') + (item.phone ? `<a href="tel:${item.phone}" onclick="event.stopPropagation()">${item.phone}</a> | ` : '') + `${villaCount} villa(s)`;
                searchText = `${item.name} ${item.email} ${item.phone}`;
                break;
            case 'contractor':
                info = item.companyName;
                subInfo = (item.email ? `<a href="mailto:${item.email}" onclick="event.stopPropagation()">${item.email}</a> | ` : '') + (item.phone ? `<a href="tel:${item.phone}" onclick="event.stopPropagation()">${item.phone}</a>` : '');
                searchText = `${item.companyName} ${item.contactPerson} ${item.email} ${item.phone}`;
                break;
        }
        
        let contractorActions = '';
        if (type === 'contractor' && item.type === 'Extern') {
            contractorActions = `<button class="beheer-btn work-order-contractor-btn" data-id="${item.id}" title="Genereer Werkbon"><i class="fa-solid fa-file-invoice"></i></button>`;
        }

        return `
            <div class="beheer-card clickable" data-search-text="${searchText.toLowerCase()}" data-type="${type}" data-id="${type === 'villa' ? item.nr : item.id}">
                <div class="beheer-card-main">
                    <div class="beheer-card-info">
                        <strong>${info}</strong>
                        <small>${subInfo}</small>
                    </div>
                    <div class="beheer-card-actions">
                        ${contractorActions}
                        <button class="beheer-btn edit edit-${type}-btn" title="Wijzigen"><i class="fa-solid fa-pencil"></i></button>
                        ${type !== 'villa' ? `<button class="beheer-btn delete delete-${type}-btn" title="Verwijderen"><i class="fa-solid fa-trash"></i></button>` : ''}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    return `
        <div>
            <div class="beheer-header">
                <input type="text" id="${searchId}" data-list="${listId}" class="beheer-search" placeholder="Zoek in ${title.toLowerCase()}...">
                ${type !== 'villa' ? `<button class="btn btn-primary" id="add-${type}-btn"><i class="fa-solid fa-plus"></i> Nieuw</button>` : ''}
            </div>
            <div class="beheer-list-container" id="${listId}">
                ${items.length > 0 ? itemsHTML : `<div class="empty-state-container"><i class="fa-solid fa-folder-open" style="color:var(--text-light)"></i><h4>Geen items</h4><p>Voeg nieuwe items toe om ze hier te zien.</p></div>`}
            </div>
        </div>
    `;
}

function loadInstellingenPage() {
    const page = document.getElementById('page-instellingen');
    const { settings } = DB;
    page.innerHTML = `
        <div class="section-container">
            <h2>Algemene Instellingen</h2>
            <form id="settings-form">
                <div class="form-grid">
                    <div>
                        <label for="setting-park-name">Parknaam</label>
                        <input type="text" id="setting-park-name" value="${settings.parkName || ''}" placeholder="bv. Landal Berger Duinen">
                    </div>
                    <div>
                        <label>Park Logo</label>
                        <div style="display:flex; align-items:center; gap:1rem;">
                            <button type="button" class="btn" id="upload-logo-btn"><i class="fa-solid fa-upload"></i> Logo Kiezen</button>
                            <button type="button" class="btn btn-secondary ${!settings.parkLogo ? 'hidden' : ''}" id="remove-logo-btn"><i class="fa-solid fa-trash"></i> Verwijderen</button>
                            <img id="logo-preview" src="${settings.parkLogo || ''}" style="max-height: 40px; ${!settings.parkLogo ? 'display:none;' : ''}">
                        </div>
                    </div>
                </div>
                <hr style="margin: 1.5rem 0;">
                <h3>Beveiliging</h3>
                <div class="form-grid">
                    <div>
                        <label for="setting-new-pin">Nieuwe Pincode (min. 4 cijfers)</label>
                        <input type="password" id="setting-new-pin" pattern="\\d{4,}" placeholder="Laat leeg om niet te wijzigen">
                    </div>
                    <div>
                        <label for="setting-confirm-pin">Bevestig Pincode</label>
                        <input type="password" id="setting-confirm-pin" placeholder="Voer nogmaals in">
                    </div>
                </div>
                <button type="submit" class="btn btn-primary"><i class="fa-solid fa-save"></i> Instellingen Opslaan</button>
            </form>
        </div>

        <div class="section-container">
            <h2>Data & Failsafe</h2>
            <div class="bulk-actions" style="display:flex; flex-wrap:wrap; gap:1rem;">
                <button class="btn btn-primary" id="download-excel-backup-btn"><i class="fa-solid fa-cloud-arrow-down"></i> Maak Veilige Kopie (.xlsx)</button>
                <button class="btn" id="import-backup-btn"><i class="fa-solid fa-cloud-arrow-up"></i> Herstel vanuit Kopie</button>
                <button class="btn btn-secondary" id="restore-internal-backup-btn"><i class="fa-solid fa-clock-rotate-left"></i> Herstel Laatste Sessie</button>
                <button class="btn btn-danger" id="reset-app-btn"><i class="fa-solid fa-triangle-exclamation"></i> App Resetten</button>
            </div>
        </div>

        <div class="section-container">
            <h2>Technische Documentatie & Handleiding</h2>
            
            <div class="documentation-section">
                <h4><i class="fa-solid fa-cloud"></i> Data Opslag & Cloud Backup (JSONBin.io)</h4>
                <p>Uw data wordt veilig en automatisch opgeslagen in een persoonlijke online kluis via de gratis service <strong>JSONBin.io</strong>. Dit is uw 'brandverzekering'. Als u uw browser-cache wist of uw computer crasht, zorgt deze online kopie ervoor dat u nooit data verliest.</p>
                <p><strong>Setup:</strong> Maak eenmalig een gratis account aan op <code>jsonbin.io</code>, creëer een nieuwe 'private bin', en plak de 'Master Key' en 'Bin ID' in de velden hieronder.</p>
                <div class="form-grid">
                    <div>
                        <label for="setting-jsonbin-key">JSONBin.io Master Key</label>
                        <input type="password" id="setting-jsonbin-key" value="${settings.jsonBinMasterKey || ''}">
                    </div>
                    <div>
                        <label for="setting-jsonbin-id">JSONBin.io Bin ID</label>
                        <input type="text" id="setting-jsonbin-id" value="${settings.jsonBinBinId || ''}">
                    </div>
                </div>
                <label for="setting-jsonbin-notes">Account Informatie (GEEN WACHTWOORDEN OPSLAAN!)</label>
                <textarea id="setting-jsonbin-notes" class="credential-notes" rows="2" placeholder="Gebruikt e-mailadres: [uw-email@adres.nl] | Wachtwoord opgeslagen in: [Naam van uw wachtwoordmanager]">${settings.jsonBinCredentialNotes || ''}</textarea>
            </div>

            <div class="documentation-section">
                <h4><i class="fa-solid fa-image"></i> Foto Opslag (ImgBB)</h4>
                <p>Alle foto's die u uploadt, worden opgeslagen via de gratis service <strong>ImgBB</strong>. Dit houdt de app zelf klein en snel.</p>
                <p><strong>Setup:</strong> Maak eenmalig een gratis account aan op <code>imgbb.com</code> en plak uw persoonlijke 'API v1 key' in het veld hieronder.</p>
                <label for="setting-api-key">ImgBB API Sleutel</label>
                <input type="text" id="setting-api-key" value="${settings.apiKey || ''}" placeholder="Plak uw gratis API sleutel hier">
                <label for="setting-imgbb-notes">Account Informatie (GEEN WACHTWOORDEN OPSLAAN!)</label>
                <textarea id="setting-imgbb-notes" class="credential-notes" rows="2" placeholder="Gebruikt e-mailadres: [uw-email@adres.nl] | Wachtwoord opgeslagen in: [Naam van uw wachtwoordmanager]">${settings.imgbbCredentialNotes || ''}</textarea>
            </div>

             <div class="documentation-section">
                <h4><i class="fa-solid fa-database"></i> Lokale Data (Browser Cache)</h4>
                <p>De app slaat ook een lokale kopie op voor snelheid en offline gebruik. <strong>Let op:</strong> het wissen van uw 'browsergeschiedenis' of 'sitegegevens' verwijdert deze lokale kopie. Dankzij de JSONBin.io backup is dit geen ramp; de data wordt bij de volgende keer opstarten automatisch hersteld vanuit uw online kluis.</p>
            </div>
        </div>
    `;

    document.getElementById('settings-form').addEventListener('submit', (e) => {
        e.preventDefault();
        DB.settings.parkName = document.getElementById('setting-park-name').value.trim();
        const newPin = document.getElementById('setting-new-pin').value;
        const confirmPin = document.getElementById('setting-confirm-pin').value;
        if (newPin || confirmPin) {
            if (newPin.length < 4) { showToast('Pincode moet minimaal 4 cijfers bevatten.', 'error'); return; }
            if (newPin !== confirmPin) { showToast('De ingevoerde pincodes komen niet overeen.', 'error'); return; }
            DB.settings.pincode = newPin;
            showToast('Instellingen en nieuwe pincode opgeslagen!', 'success');
        } else {
            showToast('Instellingen succesvol opgeslagen!', 'success');
        }
        
        // Sla ook de documentatie-velden op
        DB.settings.apiKey = document.getElementById('setting-api-key').value.trim();
        DB.settings.imgbbCredentialNotes = document.getElementById('setting-imgbb-notes').value;
        DB.settings.jsonBinMasterKey = document.getElementById('setting-jsonbin-key').value.trim();
        DB.settings.jsonBinBinId = document.getElementById('setting-jsonbin-id').value.trim();
        DB.settings.jsonBinCredentialNotes = document.getElementById('setting-jsonbin-notes').value;
        
        saveDatabase(); // Dit triggert nu ook de cloud sync
        updateParkNameHeader();
        document.getElementById('setting-new-pin').value = '';
        document.getElementById('setting-confirm-pin').value = '';
    });
}
function updateInspectionStatus(inspectionId, newStatus) { 
    const inspection = DB.inspections.find(i => i.id === inspectionId); 
    if (inspection && newStatus === 'Afgerond' && inspection.status !== 'Afgerond') { 
        openFinalizeModal(inspection); 
    } else if (inspection) { 
        inspection.status = newStatus; 
        saveDatabase(); 
        const activeTab = document.querySelector('.dossier-tab-btn.active')?.dataset.tab || 'tab-cockpit';
        if (document.getElementById('page-werkoverzicht').classList.contains('active')) { 
            renderWerkoverzichtList(); 
        } else if (document.getElementById('page-villa-detail').classList.contains('active')) { 
            showVillaDetail(inspection.villaNr, document.getElementById('back-button').dataset.origin, activeTab); 
        } 
        showToast(`Status bijgewerkt naar "${newStatus}"`, 'success'); 
    } 
}
function updateMaterialStatus(materialId, newStatus) { 
    const material = DB.materials.find(m => m.id === materialId); 
    if (material) { 
        material.status = newStatus; 
        saveDatabase(); 
        const activeTab = document.querySelector('.dossier-tab-btn.active')?.dataset.tab || 'tab-cockpit';
        if(document.getElementById('page-werkoverzicht').classList.contains('active')) { 
            renderWerkoverzichtList(); 
        } else if (document.getElementById('page-villa-detail').classList.contains('active')) { 
            showVillaDetail(material.villaNr, document.getElementById('back-button').dataset.origin, activeTab); 
        } 
        showToast(`Materiaalstatus bijgewerkt.`, 'success'); 
    } 
}
function openFinalizeModal(inspection) { const content = `<form id="modal-form"><p><strong>Gebrek:</strong> ${inspection.description}</p><label for="modal-materials">Gebruikt materiaal (optioneel, één per regel)</label><textarea id="modal-materials" rows="3">${inspection.materials.join('\n')}</textarea><label for="modal-cost">Totale kosten (optioneel, bv. 125.50)</label><input type="number" id="modal-cost" step="0.01" placeholder="0.00" value="${inspection.cost > 0 ? inspection.cost.toFixed(2) : ''}"></form>`; showModal('Klus Afronden', content, { saveText: 'Afronden' }); document.getElementById('modal-save-btn').addEventListener('click', e => { e.preventDefault(); inspection.status = 'Afgerond'; inspection.materials = document.getElementById('modal-materials').value.split('\n').filter(m => m.trim() !== ''); inspection.cost = parseFloat(document.getElementById('modal-cost').value) || 0; saveDatabase(); closeModal(); const activeTab = document.querySelector('.dossier-tab-btn.active')?.dataset.tab || 'tab-cockpit'; if (document.getElementById('page-werkoverzicht').classList.contains('active')) { renderWerkoverzichtList(); } else { showVillaDetail(inspection.villaNr, document.getElementById('back-button').dataset.origin, activeTab); } showToast('Klus succesvol afgerond!', 'success'); }); }
function showModal(title, content, options = {}) {
    const modalContainer = document.getElementById('modal-container');
    const footerHTML = options.footer || `<button type="button" class="btn btn-secondary" onclick="closeModal()">Annuleren</button><button type="button" class="btn btn-primary" id="modal-save-btn">${options.saveText || 'Opslaan'}</button>`;
    modalContainer.innerHTML = `<div class="modal-content"><div class="modal-header"><h2>${title}</h2><button class="close-btn"><i class="fa-solid fa-xmark"></i></button></div><div class="modal-body">${content}</div><div class="modal-footer">${footerHTML}</div></div>`;
    modalContainer.classList.add('visible');
}
function openPhotoOverlay(imageUrl) {
    const overlay = document.getElementById('photo-overlay');
    overlay.innerHTML = `<img src="${imageUrl}">`;
    overlay.classList.remove('hidden');
}
function openPinModal() {
    const content = `<p>Voer uw pincode in om toegang te krijgen tot de instellingen.</p><form id="pin-form"><label for="pin-input">Pincode</label><input type="password" id="pin-input" autocomplete="off" required><button type="submit" class="hidden-file-input"></button></form>`;
    showModal('Beveiligde Toegang', content, { saveText: 'Bevestig' });
    const pinInput = document.getElementById('pin-input');
    pinInput.focus();
    const pinForm = document.getElementById('pin-form');
    const saveBtn = document.getElementById('modal-save-btn');
    const submitPin = () => {
        if (pinInput.value === DB.settings.pincode) {
            closeModal();
            showPage('page-instellingen');
        } else {
            showToast('Incorrecte pincode.', 'error');
            pinInput.classList.add('input-error');
            pinInput.value = '';
            pinInput.focus();
            const lastActivePage = document.querySelector('.page.active')?.id || 'page-dashboard';
            document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
            document.querySelector(`.nav-btn[data-page="${lastActivePage}"]`).classList.add('active');
        }
    };
    pinForm.addEventListener('submit', e => { e.preventDefault(); submitPin(); });
    saveBtn.addEventListener('click', submitPin);
}
function openQuickViewModal(type, id) {
    const item = type === 'villa' ? DB.villas.find(v => v.nr === parseInt(id)) : (type === 'owner' ? DB.owners.find(o => o.id === id) : DB.contractors.find(c => c.id === id));
    if (!item) return;
    let title, content, footer;
    if (type === 'villa') {
        const villa = item;
        const owner = DB.owners.find(o => o.id === villa.ownerId);
        const thirtyDaysAgo = new Date(); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const recentDefects = DB.inspections.filter(i => i.villaNr === villa.nr && i.status !== 'Afgerond' && new Date(i.date) >= thirtyDaysAgo);
        title = `Villa ${villa.nr}`;
        content = `<div class="info-grid"><strong>Type:</strong> <span>${villa.type}</span><strong>Eigenaar:</strong> ${owner ? `<a href="#" data-quickview-type="owner" data-quickview-id="${owner.id}">${owner.name}</a>` : '<span>N.v.t.</span>'}</div><div style="margin-top:1rem; border-top:1px solid var(--border-color); padding-top:1rem;"><h3>Openstaande gebreken (30d)</h3>${recentDefects.length > 0 ? recentDefects.map(d => `<div>- ${d.description}</div>`).join('') : '<span>Geen recente openstaande gebreken.</span>'}</div>`;
        footer = `<button type="button" class="btn btn-secondary" onclick="closeModal()">Sluiten</button><button type="button" class="btn btn-primary" id="quickview-dossier-btn">Naar Dossier</button>`;
        showModal(title, content, { footer });
        document.getElementById('quickview-dossier-btn').onclick = () => { closeModal(); showVillaDetail(villa.nr, 'page-beheer'); };
    } else {
        title = type === 'owner' ? item.name : item.companyName;
        const addressString = `${item.address || ''}, ${item.city || ''}`;
        if (type === 'owner') {
            content = `<div class="info-grid"><strong>Telefoon:</strong> <a href="tel:${item.phone}">${item.phone || 'N.v.t.'}</a><strong>Email:</strong> <a href="mailto:${item.email}">${item.email || 'N.v.t.'}</a><strong>Adres:</strong> <a href="https://maps.google.com/?q=${encodeURIComponent(addressString)}" target="_blank">${item.address || 'N.v.t.'}</a><strong>IBAN:</strong> <span>${item.iban || 'N.v.t.'}</span></div>`;
        } else {
            content = `<div class="info-grid"><strong>Contactpersoon:</strong> <span>${item.contactPerson || 'N.v.t.'}</span><strong>Telefoon:</strong> <a href="tel:${item.phone}">${item.phone || 'N.v.t.'}</a><strong>Mobiel:</strong> <a href="tel:${item.mobile}">${item.mobile || 'N.v.t.'}</a><strong>Email:</strong> <a href="mailto:${item.email}">${item.email || 'N.v.t.'}</a><strong>Adres:</strong> <a href="https://maps.google.com/?q=${encodeURIComponent(addressString)}" target="_blank">${item.address || 'N.v.t.'}</a><strong>Website:</strong> <a href="//${(item.website || '').replace(/^https?:\/\//,'')}" target="_blank">${item.website || 'N.v.t.'}</a><strong>Specialisatie:</strong> <span>${item.specialization || 'N.v.t.'}</span></div>`;
        }
        footer = `<button type="button" class="btn btn-secondary" onclick="closeModal()">Sluiten</button><button type="button" class="btn btn-primary" id="quickview-edit-btn"><i class="fa-solid fa-pencil"></i> Bewerken</button>`;
        showModal(title, content, { footer });
        document.getElementById('quickview-edit-btn').onclick = () => { closeModal(); if(type === 'owner') openOwnerModal(item); if(type === 'contractor') openContractorModal(item); };
    }
}
function openActionModal({ villaNr, inspectionId = null }) {
    const isEdit = inspectionId !== null;
    const inspection = isEdit ? DB.inspections.find(i => i.id === inspectionId) : null;
    modalData = isEdit ? JSON.parse(JSON.stringify(inspection)) : { photos: { before: [], after: [] }, description: '', contractorId: '', priority: 'Normaal', materials: [], cost: 0, contractorNotes: '' };
    const currentVillaNr = isEdit ? inspection.villaNr : villaNr;
    const title = isEdit ? `Gebrek Bewerken (Villa ${currentVillaNr})` : `Nieuwe Actie (Villa ${currentVillaNr})`;
    const contractorOptions = DB.contractors.sort((a, b) => a.companyName.localeCompare(b.companyName)).map(c => `<option value="${c.id}" ${modalData.contractorId === c.id ? 'selected' : ''}>${c.companyName}</option>`).join('');
    const priorityOptions = ['Laag', 'Normaal', 'Hoog'].map(p => `<option value="${p}" ${modalData.priority === p ? 'selected' : ''}>${p}</option>`).join('');
    const modalContent = `
        <form id="modal-form" data-villa-nr="${currentVillaNr}" onsubmit="return false;">
             ${!isEdit ? `<div class="modal-body-toggle"><button type="button" class="btn btn-secondary" id="toggle-material-only"><i class="fa-solid fa-wrench"></i> Alleen materiaalverbruik loggen</button></div>` : ''}
            <div id="gebrek-fields">
                <label for="modal-desc">Omschrijving</label>
                <textarea id="modal-desc" rows="4" required>${modalData.description}</textarea>
                <label for="modal-contractor">Toewijzen aan</label>
                <select id="modal-contractor" required><option value="">-- Selecteer --</option>${contractorOptions}</select>
                <label for="modal-priority">Prioriteit</label>
                <select id="modal-priority" required>${priorityOptions}</select>
                <hr style="margin: 1.5rem 0;">
                <label>Foto's situatie</label>
                <div class="photo-gallery-container">
                    <div class="photo-gallery-grid" id="photo-gallery-grid">${renderPhotoGalleryHTML(modalData)}</div>
                </div>
                <hr style="margin: 1.5rem 0;">
                <div id="material-cost-container" style="display: none;">
                    <label for="modal-materials">Gebruikt materiaal (één per regel)</label><textarea id="modal-materials" rows="3">${(modalData.materials || []).join('\n')}</textarea>
                    <label for="modal-cost">Kosten</label><input type="number" id="modal-cost" step="0.01" placeholder="0.00" value="${modalData.cost > 0 ? modalData.cost.toFixed(2) : ''}">
                </div>
            </div>
            <div id="materiaal-fields" style="display: none;"><div class="form-inline"><div class="form-group quantity"><label>Aantal</label><input type="number" id="modal-quantity" value="1" required></div><div class="form-group"><label>Materiaal Omschrijving</label><input type="text" id="modal-mat-desc"></div></div></div>
        </form>`;
    showModal(title, modalContent, {saveText: 'Opslaan'});

    const contractorSelect = document.getElementById('modal-contractor');
    const materialCostContainer = document.getElementById('material-cost-container');
    
    const toggleMaterialFields = () => {
        const selectedId = contractorSelect.value;
        const contractor = DB.contractors.find(c => c.id === selectedId);
        materialCostContainer.style.display = (contractor && contractor.type === 'Intern') ? 'block' : 'none';
    };

    contractorSelect.addEventListener('change', toggleMaterialFields);
    if(contractorSelect.value) toggleMaterialFields();

    document.getElementById('photo-gallery-grid').onclick = (e) => {
        if (e.target.closest('.delete-photo-btn')) {
            const index = parseInt(e.target.closest('.delete-photo-btn').dataset.index);
            modalData.photos.before.splice(index, 1);
            renderPhotoGallery();
        } else if (e.target.closest('.add-photo-btn')) {
             document.getElementById('photo-upload-input').click();
        }
    };
    const form = document.getElementById('modal-form');
    document.getElementById('modal-save-btn').onclick = () => { if (form.checkValidity()) { saveAction(form, inspectionId); } else { form.reportValidity(); } };
    
    const materialToggle = document.getElementById('toggle-material-only');
    if (materialToggle) { 
        materialToggle.addEventListener('click', e => { 
            const btn = e.currentTarget;
            btn.classList.toggle('active'); 
            const isMaterialOnly = btn.classList.contains('active'); 
            
            const gebrekFields = form.querySelector('#gebrek-fields');
            const materiaalFields = form.querySelector('#materiaal-fields');
            const descInput = form.querySelector('#modal-desc');
            const contractorInput = form.querySelector('#modal-contractor');
            const priorityInput = form.querySelector('#modal-priority');
            const matDescInput = form.querySelector('#modal-mat-desc');

            gebrekFields.style.display = isMaterialOnly ? 'none' : 'block'; 
            materiaalFields.style.display = isMaterialOnly ? 'block' : 'none'; 
            
            descInput.required = !isMaterialOnly; 
            contractorInput.required = !isMaterialOnly;
            priorityInput.required = !isMaterialOnly;
            matDescInput.required = isMaterialOnly; 

            if(isMaterialOnly) {
                matDescInput.focus();
            } else {
                descInput.focus();
            }
        }); 
    }
}
async function handlePhotoUpload(event) {
    if (event.target.files.length === 0) return;
    const isPortal = document.body.classList.contains('feedback-portal-body');
    showLoader('Foto(s) uploaden...');
    for (const file of event.target.files) {
        const uploadedUrl = await uploadImageToImgBB(file);
        if (uploadedUrl) {
            if (isPortal) {
                portalPhotos.push(uploadedUrl);
            } else {
                if (!modalData.photos) modalData.photos = { before: [], after: [] };
                modalData.photos.before.push(uploadedUrl);
            }
        }
    }
    hideLoader();
    event.target.value = ''; // Reset file input
    if (isPortal) {
        renderPortalPhotoPreview();
    } else {
        renderPhotoGallery();
    }
}
function renderPhotoGallery() {
    const grid = document.getElementById('photo-gallery-grid');
    if (grid) grid.innerHTML = renderPhotoGalleryHTML(modalData);
}
function renderPhotoGalleryHTML(data) {
    const photoThumbs = (data.photos && data.photos.before || []).map((url, index) => `
        <div class="photo-thumbnail" style="background-image: url('${url}')">
            <button type="button" class="delete-photo-btn" data-index="${index}">&times;</button>
        </div>`).join('');
    return photoThumbs + `<div id="add-photo-label" class="add-photo-btn"><i class="fa-solid fa-camera"></i></div>`;
}
async function saveAction(form, inspectionId) {
    showLoader('Actie opslaan...');
    const isMaterialOnly = form.querySelector('#materiaal-fields').style.display === 'block';
    const villaNr = parseInt(form.dataset.villaNr);
    const activeTab = document.querySelector('.dossier-tab-btn.active')?.dataset.tab || 'tab-cockpit';

    if (isMaterialOnly) {
        const quantity = form.querySelector('#modal-quantity').value;
        const description = form.querySelector('#modal-mat-desc').value;
        DB.materials.push({ id: `MAT-${Date.now()}`, villaNr, date: new Date().toISOString().split('T')[0], quantity: quantity, description: description, status: 'Te verwerken' });
        saveDatabase();
        closeModal();
        hideLoader();
        if (document.getElementById('page-villa-detail').classList.contains('active')) {
            showVillaDetail(villaNr, document.getElementById('back-button').dataset.origin, 'tab-taken');
        } else {
            loadDashboard();
        }
        showToast('Materiaal succesvol gelogd!', 'success');
        return;
    }

    const dataToSave = {
        description: form.querySelector('#modal-desc').value,
        contractorId: form.querySelector('#modal-contractor').value,
        priority: form.querySelector('#modal-priority').value,
        photos: modalData.photos,
        materials: form.querySelector('#modal-materials').value.split('\n').filter(m => m.trim() !== ''),
        cost: parseFloat(form.querySelector('#modal-cost').value) || 0,
        status: modalData.status || 'Open'
    };
    let currentInspection;
    if (inspectionId) {
        currentInspection = DB.inspections.find(i => i.id === inspectionId);
        Object.assign(currentInspection, dataToSave);
    } else {
        currentInspection = {
            id: `INS-${Date.now()}`,
            villaNr: villaNr,
            date: new Date().toISOString().split('T')[0],
            contractorNotes: '',
            managerNotes: '',
            ...dataToSave
        };
        DB.inspections.push(currentInspection);
    }
    saveDatabase();
    closeModal();
    hideLoader();
    if (document.getElementById('page-werkoverzicht').classList.contains('active')) { renderWerkoverzichtList(); } 
    else if (document.getElementById('page-villa-detail').classList.contains('active')) { showVillaDetail(currentInspection.villaNr, document.getElementById('back-button').dataset.origin, activeTab); } 
    else { loadDashboard(); }
    showToast('Actie succesvol opgeslagen!', 'success');
}
function openVillaModal(villa) { 
    const isEdit = !!villa;
    const villaNr = isEdit ? villa.nr : '';
    const villaType = isEdit ? villa.type : '';
    const ownerId = isEdit ? villa.ownerId : '';
    const notes = isEdit ? villa.notes : '';

    const ownerOptions = DB.owners.map(o => `<option value="${o.id}" ${ownerId === o.id ? 'selected' : ''}>${o.name}</option>`).join(''); 
    showModal(`Villa ${villaNr} Bewerken`, `<form id="modal-form">
        <label>Villa Nummer</label><input type="number" value="${villaNr}" disabled>
        <label for="modal-type">Type</label><input type="text" id="modal-type" value="${villaType}" required>
        <label for="modal-owner">Eigenaar</label><select id="modal-owner" required><option value="">-- Selecteer Eigenaar --</option>${ownerOptions}</select>
        <label for="modal-villa-notes">Extra Info (bv. TV codes)</label><textarea id="modal-villa-notes" rows="3">${notes}</textarea>
    </form>`, {saveText: 'Opslaan'}); 
    document.getElementById('modal-save-btn').onclick = () => document.getElementById('modal-form').requestSubmit(); 
    document.getElementById('modal-form').addEventListener('submit', (e) => saveVilla(e, villaNr)); 
}
function saveVilla(e, villaNr) { e.preventDefault(); const villa = DB.villas.find(v => v.nr === villaNr); villa.type = e.target.querySelector('#modal-type').value; villa.ownerId = e.target.querySelector('#modal-owner').value; villa.notes = e.target.querySelector('#modal-villa-notes').value; saveDatabase(); closeModal(); loadBeheerPage(); showToast('Villa opgeslagen!', 'success'); }
function openOwnerModal(owner = null) {
    const isEdit = owner !== null;
    let linkedVillasHTML = '';
    if(isEdit) { const linkedVillas = DB.villas.filter(v => v.ownerId === owner.id); if(linkedVillas.length > 0) { linkedVillasHTML = `<div class="linked-villas-section"><h3>Gekoppelde Villa's</h3><ul class="linked-villas-list">${linkedVillas.map(v => `<li>Villa ${v.nr}</li>`).join('')}</ul></div>`; } }
    const content = `<form id="modal-form"><div class="form-grid"><div><label>Naam</label><input type="text" id="modal-name" value="${isEdit ? owner.name : ''}" required></div><div><label>Telefoon</label><input type="tel" id="modal-phone" value="${isEdit ? (owner.phone || '') : ''}"></div><div><label>Email</label><input type="email" id="modal-email" value="${isEdit ? owner.email : ''}" required></div><div><label>IBAN</label><input type="text" id="modal-iban" value="${isEdit ? (owner.iban || '') : ''}"></div></div><label>Adres</label><input type="text" id="modal-address" value="${isEdit ? (owner.address || '') : ''}"><div class="form-grid"><div><label>Woonplaats</label><input type="text" id="modal-city" value="${isEdit ? (owner.city || '') : ''}"></div><div><label>Land</label><input type="text" id="modal-country" value="${isEdit ? (owner.country || '') : ''}"></div></div><label>Extra info</label><textarea id="modal-notes" rows="3">${isEdit ? (owner.notes || '') : ''}</textarea>${linkedVillasHTML}</form>`;
    showModal(isEdit ? 'Eigenaar Bewerken' : 'Nieuwe Eigenaar', content, { saveText: isEdit ? 'Opslaan' : 'Toevoegen' });
    document.getElementById('modal-save-btn').onclick = () => document.getElementById('modal-form').requestSubmit(); document.getElementById('modal-form').addEventListener('submit', (e) => saveOwner(e, owner ? owner.id : null));
}
function saveOwner(e, ownerId) {
    e.preventDefault(); const form = e.target;
    const ownerData = { name: form.querySelector('#modal-name').value, phone: form.querySelector('#modal-phone').value, email: form.querySelector('#modal-email').value, iban: form.querySelector('#modal-iban').value, address: form.querySelector('#modal-address').value, city: form.querySelector('#modal-city').value, country: form.querySelector('#modal-country').value, notes: form.querySelector('#modal-notes').value };
    if (ownerId) { const index = DB.owners.findIndex(o => o.id === ownerId); DB.owners[index] = { ...DB.owners[index], ...ownerData }; } else { DB.owners.push({ id: `OWN-${Date.now()}`, ...ownerData }); }
    saveDatabase(); closeModal(); loadBeheerPage(); showToast('Eigenaar opgeslagen!', 'success');
}
function openContractorModal(c = null) {
    const isEdit = c !== null;
    const specializations = ['Algemeen', 'Loodgieter', 'Elektricien', 'Schilder', 'Tuinman', 'Schoonmaak', 'IT & TV'];
    const specializationOptions = specializations.map(s => `<option value="${s}" ${isEdit && c.specialization === s ? 'selected' : ''}>${s}</option>`).join('');
    const content = `<form id="modal-form">
        <div class="form-grid">
            <div><label>Bedrijfsnaam</label><input type="text" id="modal-company" value="${isEdit ? c.companyName : ''}" required></div>
            <div><label>Contactpersoon</label><input type="text" id="modal-contact" value="${isEdit ? (c.contactPerson || '') : ''}"></div>
        </div>
        <div class="form-grid">
            <div><label>Telefoonnummer</label><input type="tel" id="modal-phone" value="${isEdit ? (c.phone || '') : ''}"></div>
            <div><label>Mobiel nr.</label><input type="tel" id="modal-mobile" value="${isEdit ? (c.mobile || '') : ''}"></div>
        </div>
        <label>E-mail</label><input type="email" id="modal-email" value="${isEdit ? (c.email || '') : ''}">
        <div class="form-grid">
             <div><label>Adres</label><input type="text" id="modal-address" value="${isEdit ? (c.address || '') : ''}"></div>
             <div><label>Woonplaats</label><input type="text" id="modal-city" value="${isEdit ? (c.city || '') : ''}"></div>
        </div>
        <label>Webadres</label><input type="text" id="modal-website" value="${isEdit ? (c.website || '') : ''}">
        <div class="form-grid">
            <div><label>Type</label><select id="modal-contractor-type"><option value="Intern" ${isEdit && c.type === 'Intern' ? 'selected' : ''}>Intern</option><option value="Extern" ${isEdit && c.type === 'Extern' ? 'selected' : ''}>Extern</option></select></div>
            <div><label>Specialisatie</label><select id="modal-specialization">${specializationOptions}</select></div>
        </div>
        <label>Extra info</label><textarea id="modal-notes" rows="3">${isEdit ? (c.notes || '') : ''}</textarea>
    </form>`;
    showModal(isEdit ? `Aannemer Bewerken` : 'Nieuwe Aannemer', content, { saveText: isEdit ? 'Opslaan' : 'Toevoegen' });
    document.getElementById('modal-save-btn').onclick = () => document.getElementById('modal-form').requestSubmit(); document.getElementById('modal-form').addEventListener('submit', (e) => saveContractor(e, c ? c.id : null));
}
function saveContractor(e, contractorId) {
    e.preventDefault(); const form = e.target;
    const data = { 
        companyName: form.querySelector('#modal-company').value, 
        contactPerson: form.querySelector('#modal-contact').value, 
        phone: form.querySelector('#modal-phone').value, 
        mobile: form.querySelector('#modal-mobile').value, 
        email: form.querySelector('#modal-email').value, 
        address: form.querySelector('#modal-address').value,
        city: form.querySelector('#modal-city').value,
        website: form.querySelector('#modal-website').value, 
        type: form.querySelector('#modal-contractor-type').value, 
        specialization: form.querySelector('#modal-specialization').value, 
        notes: form.querySelector('#modal-notes').value 
    };
    if (contractorId) { const index = DB.contractors.findIndex(c => c.id === contractorId); DB.contractors[index] = { ...DB.contractors[index], ...data }; } else { DB.contractors.push({ id: `CON-${Date.now()}`, ...data }); }
    saveDatabase(); closeModal(); loadBeheerPage(); showToast('Aannemer opgeslagen!', 'success');
}
function openDeleteConfirmModal(type, id) {
    const item = type === 'owner' ? DB.owners.find(o => o.id === id) : DB.contractors.find(c => c.id === id);
    const name = type === 'owner' ? item.name : item.companyName;
    let warning = '';
    if(type === 'owner') { const villaCount = DB.villas.filter(v => v.ownerId === id).length; if(villaCount > 0) warning = `<p style="color:var(--red-high); font-weight:500;">Let op: Deze eigenaar is gekoppeld aan ${villaCount} villa(s). Deze koppeling wordt verbroken.</p>`; }
    const title = `Zeker weten?`;
    const content = `<p>U staat op het punt om <strong>${name}</strong> permanent te verwijderen.</p>${warning}<p>Dit kan niet ongedaan worden gemaakt. Typ "${name.substring(0,4)}" om te bevestigen.</p><input type="text" id="delete-confirm-input" placeholder="Typ '${name.substring(0,4)}' hier" autocomplete="off">`;
    showModal(title, content, { footer: `<button type="button" class="btn btn-secondary" onclick="closeModal()">Annuleren</button><button type="button" class="btn btn-danger" id="confirm-delete-btn" disabled>Ja, verwijder</button>` });
    const confirmInput = document.getElementById('delete-confirm-input');
    const deleteBtn = document.getElementById('confirm-delete-btn');
    confirmInput.addEventListener('keyup', () => { deleteBtn.disabled = confirmInput.value !== name.substring(0,4); });
    deleteBtn.addEventListener('click', () => {
        if(type === 'owner') { DB.villas.forEach(v => { if (v.ownerId === id) v.ownerId = null; }); DB.owners = DB.owners.filter(o => o.id !== id); } else { DB.inspections.forEach(i => { if (i.contractorId === id) i.contractorId = null; }); DB.contractors = DB.contractors.filter(c => c.id !== id); }
        saveDatabase(); closeModal(); loadBeheerPage(); showToast(`${name} is verwijderd.`, 'success');
    });
}
function updateDateHeader() { const now = new Date(); const dateString = now.toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' }); const getWeekNumber = (d) => { d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay()||7)); var yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1)); var weekNo = Math.ceil((((d - yearStart) / 86400000) + 1)/7); return weekNo; }; document.getElementById('date-container').innerHTML = `${dateString} | Week ${getWeekNumber(now)}`; }
function updateParkNameHeader() { document.getElementById('park-name-header').textContent = DB.settings.parkName; }
async function uploadImageToImgBB(file) {
    const apiKey = DB.settings.apiKey;
    if (!apiKey) { showToast("API Key voor foto-opslag ontbreekt. Stel deze in via de Instellingen pagina.", "error"); return null; }
    const formData = new FormData();
    formData.append('image', file);
    try {
        const response = await fetch(`https://api.imgbb.com/1/upload?key=${apiKey}`, { method: 'POST', body: formData });
        const result = await response.json();
        if (result.success) { showToast("Foto succesvol geüpload!", "success"); return result.data.url; }
        else { showToast(`Foto-upload mislukt: ${result.error.message}`, "error"); return null; }
    } catch (error) { showToast("Netwerkfout bij foto-upload.", "error"); return null; }
}
function showLoader(message = 'Laden...') { const loader = document.getElementById('loader'); loader.querySelector('p').textContent = message; loader.classList.remove('hidden'); loader.style.display = 'flex'; }
function hideLoader() { document.getElementById('loader').classList.add('hidden'); }
function showToast(message, type = 'success') { const container = document.getElementById('toast-container'); const toast = document.createElement('div'); toast.className = `toast ${type}`; toast.textContent = message; container.appendChild(toast); setTimeout(() => { toast.remove() }, 3000); }
function closeModal() { document.getElementById('modal-container').classList.remove('visible'); }

// --- DATA BEHEER & FAILSAFE FUNCTIES ---

function updateBackupStatusIndicator() {
    const indicator = document.getElementById('backup-status-indicator');
    if (!indicator) return;

    const { lastCloudSync, jsonBinMasterKey, jsonBinBinId } = DB.settings;
    if (!jsonBinMasterKey || !jsonBinBinId) {
        indicator.innerHTML = `<span class="error" title="Cloud backup is niet geconfigureerd"><i class="fa-solid fa-cloud-slash"></i> Geen Cloud Backup</span>`;
        return;
    }
    
    if (!lastCloudSync) {
        indicator.innerHTML = `<span class="warn" title="Nog geen backup gemaakt"><i class="fa-solid fa-cloud-arrow-up"></i> Wacht op Sync</span>`;
        return;
    }

    const now = new Date();
    const lastSyncDate = new Date(lastCloudSync);
    const diffHours = (now - lastSyncDate) / (1000 * 60 * 60);

    if (diffHours < 12) {
        indicator.innerHTML = `<span class="ok" title="Laatste sync: ${lastSyncDate.toLocaleString()}"><i class="fa-solid fa-cloud-check"></i> Data Veilig</span>`;
    } else if (diffHours < 24) {
        indicator.innerHTML = `<span class="warn" title="Laatste sync: ${lastSyncDate.toLocaleString()}"><i class="fa-solid fa-cloud-clock"></i> Sync >12u geleden</span>`;
    } else {
        indicator.innerHTML = `<span class="error" title="Laatste sync: ${lastSyncDate.toLocaleString()}"><i class="fa-solid fa-cloud-error"></i> Sync >24u geleden</span>`;
    }
}

function handleLogoUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        DB.settings.parkLogo = e.target.result;
        saveDatabase();
        document.getElementById('logo-preview').src = e.target.result;
        document.getElementById('logo-preview').style.display = 'block';
        document.getElementById('remove-logo-btn').classList.remove('hidden');
        showToast("Logo opgeslagen!", "success");
    };
    reader.readAsDataURL(file);
}

function removeParkLogo() {
    DB.settings.parkLogo = "";
    saveDatabase();
    document.getElementById('logo-preview').src = "";
    document.getElementById('logo-preview').style.display = 'none';
    document.getElementById('remove-logo-btn').classList.add('hidden');
    showToast("Logo verwijderd.", "success");
}

function downloadExcelBackup() {
    DB.settings.lastBackupTimestamp = new Date().toISOString();
    saveDatabase(); // Sla timestamp op voor de zekerheid

    const wb = XLSX.utils.book_new();
    const settingsForExport = [{ ...DB.settings }];
    delete settingsForExport[0].parkLogo; // Verwijder grote base64 string

    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settingsForExport), "Instellingen");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(DB.villas), "Villas");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(DB.owners), "Eigenaren");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(DB.contractors), "Aannemers");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(DB.inspections), "Gebreken");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(DB.materials), "Materialen");
    
    const date = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `Villa_Inspectie_Backup_${date}.xlsx`);
    showToast('Veilige kopie wordt gedownload.', 'success');
}

function handleExcelImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    openConfirmModal("Weet u zeker dat u wilt herstellen vanuit dit bestand? Alle huidige data op dit apparaat wordt overschreven.", () => {
        showLoader('Backup herstellen...');
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, {type: 'array'});
                
                const newDB = {};
                newDB.settings = XLSX.utils.sheet_to_json(workbook.Sheets["Instellingen"])[0];
                newDB.villas = XLSX.utils.sheet_to_json(workbook.Sheets["Villas"]);
                newDB.owners = XLSX.utils.sheet_to_json(workbook.Sheets["Eigenaren"]);
                newDB.contractors = XLSX.utils.sheet_to_json(workbook.Sheets["Aannemers"]);
                newDB.inspections = XLSX.utils.sheet_to_json(workbook.Sheets["Gebreken"]);
                newDB.materials = XLSX.utils.sheet_to_json(workbook.Sheets["Materialen"]);

                // Behoud het logo als het al bestond
                newDB.settings.parkLogo = DB.settings.parkLogo || "";

                DB = newDB;
                saveDatabase(); // Slaat lokaal op en triggert cloud sync
                hideLoader();
                showToast("Herstel succesvol! App wordt herladen.", "success");
                setTimeout(() => location.reload(), 1500);

            } catch(error) {
                hideLoader();
                showToast(`Fout bij importeren: ${error.message}`, "error");
            }
        };
        reader.readAsArrayBuffer(file);
    });
    event.target.value = ''; // Reset input
}

function restoreInternalBackup() {
    const backupData = localStorage.getItem(`${DB_KEY}_backup`);
    if (!backupData) {
        showToast("Geen interne backup gevonden.", "error");
        return;
    }
    openConfirmModal("Weet u zeker dat u wilt terugkeren naar de staat van de laatste keer dat de app is opgestart?", () => {
        DB = JSON.parse(backupData);
        saveDatabase();
        showToast("Herstel naar laatste sessie voltooid! App wordt herladen.", "success");
        setTimeout(() => location.reload(), 1500);
    });
}

function openResetAppModal() {
    const title = "Applicatie Resetten";
    const content = `<p><strong>WAARSCHUWING:</strong> U staat op het punt alle data in deze applicatie permanent te verwijderen. Dit kan niet ongedaan worden gemaakt.</p><p>We raden sterk aan eerst een veilige kopie te downloaden.</p><p>Typ "RESET" in het onderstaande veld om te bevestigen.</p><input type="text" id="reset-confirm-input" placeholder="Typ 'RESET' hier">`;
    const footer = `<button type="button" class="btn btn-secondary" onclick="closeModal()">Annuleren</button><button type="button" class="btn btn-danger" id="confirm-reset-btn" disabled>Ja, Reset de App</button>`;
    showModal(title, content, { footer });
    const confirmInput = document.getElementById('reset-confirm-input');
    const resetBtn = document.getElementById('confirm-reset-btn');
    confirmInput.addEventListener('keyup', () => { resetBtn.disabled = confirmInput.value !== 'RESET'; });
    resetBtn.addEventListener('click', () => {
        if (confirmInput.value === 'RESET') {
            DB = JSON.parse(JSON.stringify(defaultData)); // Reset naar default
            saveDatabase(); // Slaat lokaal op en wist de cloud
            showToast("Applicatie is gereset en wordt herladen.", "success");
            setTimeout(() => location.reload(), 1500);
        }
    });
}
// --- PDF & INTERACTIEVE WERKBON FUNCTIES ---

/**
 * Genereert een Data URL voor een QR code voor de gegeven tekst en grootte.
 */
function generateQrCodeDataUrl(text, size = 128) {
    return new Promise((resolve, reject) => {
        const tempDiv = document.createElement('div');
        tempDiv.style.display = 'none';
        document.body.appendChild(tempDiv);
        new QRCode(tempDiv, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.H });
        setTimeout(() => {
            try {
                const canvas = tempDiv.querySelector('canvas');
                if (canvas) { resolve(canvas.toDataURL()); } 
                else { reject(new Error('QR code canvas niet gevonden.')); }
            } catch (e) { reject(e); } 
            finally { document.body.removeChild(tempDiv); }
        }, 150); 
    });
}

/**
 * Genereert de PDF voor een individuele werkbon met een preview modal.
 */
async function generateWorkOrderPDF(inspectionId) {
    const inspection = DB.inspections.find(i => i.id === inspectionId);
    if (!inspection) { showToast('Gebrek niet gevonden.', 'error'); return; }

    const villa = DB.villas.find(v => v.nr === inspection.villaNr);
    const contractor = DB.contractors.find(c => c.id === inspection.contractorId);
    
    const previewOverlay = document.getElementById('pdf-preview-overlay');
    previewOverlay.classList.remove('hidden');
    previewOverlay.innerHTML = `
        <div id="pdf-preview-controls">
            <div class="spinner"></div>
            <p>Werkbon voorbeeld laden...</p>
        </div>
        <div id="pdf-preview-content"></div>`;

    try {
        const feedbackUrl = `${window.location.origin}${window.location.pathname}?bon=${inspection.id}`;
        const qrCodeDataURL = await generateQrCodeDataUrl(feedbackUrl, 128);
        const imageUrl = inspection.photos.before.length > 0 ? inspection.photos.before[0] : null;
        const logoHTML = DB.settings.parkLogo ? `<img src="${DB.settings.parkLogo}" style="max-height: 50px; max-width: 150px;">` : `<h1 style="color: #004346; margin: 0; font-size: 2.5rem; font-family: 'Lora', serif;">${DB.settings.parkName}</h1>`;

        const previewContent = document.getElementById('pdf-preview-content');
        previewContent.innerHTML = `
            <div class="pdf-preview-page" style="display: flex; flex-direction: column;">
                <div class="pdf-preview-page-content" style="flex-grow: 1; display: flex; flex-direction: column;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #333; padding-bottom: 20px;">
                        <div>${logoHTML}</div>
                        <div>
                            <p style="margin: 0; text-align: right;"><strong>Bonnummer:</strong> ${inspection.id}</p>
                            <p style="margin: 0; text-align: right;"><strong>Datum:</strong> ${new Date(inspection.date).toLocaleDateString()}</p>
                        </div>
                    </div>
                    <div style="margin-top: 30px; display: flex; justify-content: space-between;">
                        <div><h3 style="border-bottom: 1px solid #ccc; padding-bottom: 5px; margin-top: 0; font-family: 'Lora', serif;">Locatie</h3><p><strong>Villa:</strong> ${villa.nr}</p><p><strong>Type:</strong> ${villa.type}</p></div>
                        <div><h3 style="border-bottom: 1px solid #ccc; padding-bottom: 5px; margin-top: 0; font-family: 'Lora', serif;">Uit te voeren door</h3><p><strong>Aannemer:</strong> ${contractor ? contractor.companyName : 'N.v.t.'}</p><p><strong>Contact:</strong> ${contractor ? (contractor.contactPerson || contractor.phone) : 'N.v.t.'}</p></div>
                    </div>
                    <div style="margin-top: 30px;"><h3 style="border-bottom: 1px solid #ccc; padding-bottom: 5px; font-family: 'Lora', serif;">Omschrijving Werkzaamheden</h3><p style="font-size: 1.1em; white-space: pre-wrap;">${inspection.description}</p><p><strong>Prioriteit:</strong> ${inspection.priority}</p></div>
                    <div style="flex-grow: 1;"></div>
                    <div style="padding-top: 30px; display: flex; justify-content: space-between; align-items: flex-end;">
                        <div style="font-size: 0.8em; color: #555;">
                            <p>Handtekening na akkoord:</p>
                            <div style="height: 80px; width: 300px; border: 1px solid #ccc; margin-top: 10px;"></div>
                        </div>
                        <div style="text-align: center;">
                            <h3 style="margin-bottom: 10px; border-bottom: 1px solid #ccc; padding-bottom: 5px; font-family: 'Lora', serif;">Scan voor Feedback</h3>
                            <div style="padding: 10px; background: white; border: 1px solid #ccc; display: inline-block;">
                                <img src="${qrCodeDataURL}" alt="QR Code" style="width: 128px; height: 128px;">
                            </div>
                            <p style="font-size: 0.8em; margin-top: 5px;">Werk gereed? Scan de code.</p>
                        </div>
                    </div>
                </div>
            </div>
            ${imageUrl ? `
            <div class="pdf-preview-page">
                <div class="pdf-preview-page-content">
                    <h2 style="color: #004346; border-bottom: 2px solid #333; padding-bottom: 10px; font-family: 'Lora', serif;">Bijlage: Situatie Voor</h2>
                    <p><strong>Bonnummer:</strong> ${inspection.id} / <strong>Villa:</strong> ${villa.nr}</p>
                    <div style="margin-top: 20px; text-align: center;">
                        <img id="pdf-image" src="${imageUrl}" style="max-width: 180mm; max-height: 220mm; border: 1px solid #ccc; padding: 5px;">
                    </div>
                </div>
            </div>` : ''}
        `;
        
        const imagePromises = [];
        const mainImage = previewContent.querySelector('#pdf-image');
        if (mainImage) { 
            imagePromises.push(new Promise(resolve => {
                if (mainImage.complete) resolve();
                else { mainImage.onload = resolve; mainImage.onerror = resolve; }
            }));
        }
        await Promise.all(imagePromises);

        const controls = document.getElementById('pdf-preview-controls');
        controls.innerHTML = `
            <button id="pdf-download-btn" class="btn btn-approve"><i class="fa-solid fa-download"></i> Download PDF</button>
            <button id="pdf-cancel-btn" class="btn btn-secondary">Annuleren</button>
        `;

        document.getElementById('pdf-download-btn').onclick = () => {
            showLoader('PDF downloaden...');
            const contentToPrint = document.getElementById('pdf-preview-content');
            controls.style.display = 'none';
            html2pdf().from(contentToPrint).set({
                margin: 0, filename: `werkbon_${inspection.id}_villa_${villa.nr}.pdf`,
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                pagebreak: { mode: 'css', after: '.pdf-preview-page' }
            }).save().then(() => {
                previewOverlay.classList.add('hidden');
                hideLoader();
            });
        };
        document.getElementById('pdf-cancel-btn').onclick = () => previewOverlay.classList.add('hidden');

    } catch (error) {
        console.error("Fout bij genereren PDF:", error);
        showToast('Fout bij genereren van PDF. Controleer de console.', 'error');
        previewOverlay.classList.add('hidden');
    }
}

async function downloadWorklistPDF() {
    const contractorId = document.getElementById('filter-contractor').value;
    
    if (contractorId === 'alles') {
        if (currentWorklist.length === 0) {
            showToast('Er zijn geen items in de huidige selectie om te downloaden.', 'error');
            return;
        }
        generateInternalWorklistPDF();
        return;
    }
    
    const contractor = DB.contractors.find(c => c.id === contractorId);
    
    if (contractor && contractor.type === 'Extern') {
        generateExternalWorkOrderPDF(contractor, true); 
    } else {
        if (currentWorklist.length === 0) {
            showToast('Er zijn geen items in de huidige selectie om te downloaden.', 'error');
            return;
        }
        generateInternalWorklistPDF();
    }
}

/**
 * Genereert de professionele "taakkaart" werkbon voor een EXTERNE aannemer.
 * @param {object} contractor Het aannemer object.
 * @param {boolean} ignorePageFilters Of de filters van de werklijst genegeerd moeten worden.
 */
async function generateExternalWorkOrderPDF(contractor, ignorePageFilters = false) {
    let openTasks;

    if(ignorePageFilters) {
        openTasks = DB.inspections.filter(i => 
            i.contractorId === contractor.id && 
            (i.status === 'Open' || i.status === 'In Behandeling')
        ).sort((a,b) => a.villaNr - b.villaNr);
    } else {
        openTasks = currentWorklist.filter(i => i.itemType === 'gebrek' && (i.status === 'Open' || i.status === 'In Behandeling'));
    }

    if (openTasks.length === 0) {
        showToast(`Geen openstaande taken gevonden voor ${contractor.companyName}.`, 'success');
        return;
    }

    const previewOverlay = document.getElementById('pdf-preview-overlay');
    previewOverlay.classList.remove('hidden');
    previewOverlay.innerHTML = `
        <div id="pdf-preview-controls">
            <div class="spinner"></div>
            <p>Werkbon voor ${contractor.companyName} laden (QR codes: 0/${openTasks.length})...</p>
        </div>
        <div id="pdf-preview-content"></div>`;
    
    const controls = document.getElementById('pdf-preview-controls');
    const statusP = controls.querySelector('p');

    try {
        let generatedCount = 0;
        const qrCodePromises = openTasks.map(task => {
            const feedbackUrl = `${window.location.origin}${window.location.pathname}?bon=${task.id}`;
            return generateQrCodeDataUrl(feedbackUrl, 160).then(dataUrl => {
                generatedCount++;
                statusP.textContent = `Werkbon voor ${contractor.companyName} laden (QR codes: ${generatedCount}/${openTasks.length})...`;
                return { id: task.id, qr: dataUrl };
            });
        });
        
        const qrCodeResults = await Promise.all(qrCodePromises);
        const qrCodeMap = qrCodeResults.reduce((acc, result) => { acc[result.id] = result.qr; return acc; }, {});
        
        const tasksByVilla = openTasks.reduce((acc, task) => {
          if (!acc[task.villaNr]) acc[task.villaNr] = [];
          acc[task.villaNr].push(task);
          return acc;
        }, {});

        let reportHTML = '';
        for (const villaNr in tasksByVilla) {
            tasksByVilla[villaNr].forEach(task => {
                reportHTML += `
                <div class="pdf-task-card">
                    <div class="task-card-header">
                        <span>VILLA ${task.villaNr}</span>
                        <span class="pdf-status-tag status-${task.status.replace(/ /g, '-')}">${task.status}</span>
                    </div>
                    <div class="task-card-main">
                        <div class="task-card-info">
                            <div class="task-card-info-grid">
                                <i class="fa-solid fa-calendar-days"></i> <span>${new Date(task.date).toLocaleDateString()}</span>
                                <i class="fa-solid fa-triangle-exclamation"></i> <span class="priority-${task.priority}">Prioriteit ${task.priority}</span>
                                <i class="fa-solid fa-wrench"></i> <span>${task.description}</span>
                            </div>
                        </div>
                        <div class="task-card-qr">
                            <img src="${qrCodeMap[task.id]}">
                            <p>Scan voor details & afhandeling</p>
                        </div>
                    </div>
                </div>`;
            });
            reportHTML += `
            <div class="signature-block">
                <strong>Gereedmelding Villa ${villaNr}</strong>
                <div class="signature-block-content">
                    <span>Handtekening:</span>
                    <div class="signature-line"></div>
                </div>
            </div>`;
        }
        
        const logoHTML = DB.settings.parkLogo ? `<img src="${DB.settings.parkLogo}" style="max-height: 50px; max-width: 150px;">` : `<h1 style="color: #004346; margin: 0; font-family: 'Lora', serif;">${DB.settings.parkName}</h1>`;

        const previewContent = document.getElementById('pdf-preview-content');
        previewContent.innerHTML = `
            <div class="pdf-preview-page">
                <div class="pdf-header">
                    ${logoHTML}
                    <h2 style="font-weight: normal; margin: 0.5rem 0 1rem 0; font-family: 'Lora', serif;">${contractor.companyName}</h2>
                    <p style="font-size: 0.9rem; margin: 0.2rem 0;"><strong>Contact:</strong> ${contractor.contactPerson || 'N.v.t.'}</p>
                    <p style="font-size: 0.9rem; margin: 0.2rem 0;"><strong>Telefoon:</strong> ${contractor.phone || 'N.v.t.'}</p>
                    <p style="font-size: 0.9rem; margin: 0.2rem 0;"><strong>E-mail:</strong> ${contractor.email || 'N.v.t.'}</p>
                </div>
                <div class="pdf-preview-page-content">${reportHTML}</div>
            </div>`;
        
        controls.innerHTML = `
            <button id="pdf-download-btn" class="btn btn-approve"><i class="fa-solid fa-download"></i> Download PDF</button>
            <button id="pdf-cancel-btn" class="btn btn-secondary">Annuleren</button>
        `;

        document.getElementById('pdf-download-btn').onclick = () => {
            showLoader('PDF downloaden...');
            const contentToPrint = document.getElementById('pdf-preview-content');
            controls.style.display = 'none';
            html2pdf().from(contentToPrint).set({
                margin: 0, filename: `Werkbon_${contractor.companyName.replace(/\s/g, '_')}.pdf`,
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
            }).save().then(() => {
                previewOverlay.classList.add('hidden');
                hideLoader();
            });
        };
        document.getElementById('pdf-cancel-btn').onclick = () => previewOverlay.classList.add('hidden');

    } catch (error) {
        console.error("Fout bij genereren aannemer werkbon:", error);
        showToast('Fout bij genereren werkbon. Controleer de console.', 'error');
        previewOverlay.classList.add('hidden');
    }
}

/**
 * Genereert de simpele, printvriendelijke tabel voor INTERN gebruik.
 */
async function generateInternalWorklistPDF() {
    const tasks = currentWorklist.filter(item => item.itemType === 'gebrek');
    if (tasks.length === 0) {
        showToast('Geen gebreken gevonden in de huidige selectie om af te drukken.', 'success');
        return;
    }

    const previewOverlay = document.getElementById('pdf-preview-overlay');
    previewOverlay.classList.remove('hidden');
    previewOverlay.innerHTML = `
        <div id="pdf-preview-controls">
            <div class="spinner"></div>
            <p>Interne werklijst laden (QR codes: 0/${tasks.length})...</p>
        </div>
        <div id="pdf-preview-content"></div>`;
    
    const controls = document.getElementById('pdf-preview-controls');
    const statusP = controls.querySelector('p');

    try {
        let generatedCount = 0;
        const qrCodePromises = tasks.map(item => {
            const feedbackUrl = `${window.location.origin}${window.location.pathname}?bon=${item.id}`;
            return generateQrCodeDataUrl(feedbackUrl, 80).then(dataUrl => {
                generatedCount++;
                statusP.textContent = `Interne werklijst laden (QR codes: ${generatedCount}/${tasks.length})...`;
                return { id: item.id, qr: dataUrl };
            });
        });
        
        const qrCodeResults = await Promise.all(qrCodePromises);
        const qrCodeMap = qrCodeResults.reduce((acc, result) => { acc[result.id] = result.qr; return acc; }, {});

        let filterSummary = [
            { id: 'filter-type', label: 'Type' },
            { id: 'filter-villa', label: 'Villa' },
            { id: 'filter-status', label: 'Status' },
            { id: 'filter-contractor', label: 'Aannemer' },
        ].map(f => {
            const select = document.getElementById(f.id);
            if (select && select.value !== 'alles') {
                return `<strong>${f.label}:</strong> ${select.options[select.selectedIndex].text}`;
            }
            return null;
        }).filter(Boolean).join(' &nbsp; | &nbsp; ');
        
        if (!filterSummary) filterSummary = "Geen filters actief";
        
        const tableRowsHTML = tasks.map(item => `
            <tr style="border-top: 1px solid #eee;">
                <td style="padding: 8px; vertical-align: middle; text-align: center;">${item.villaNr}</td>
                <td style="padding: 8px; vertical-align: middle;">${item.description}</td>
                <td style="padding: 8px; vertical-align: middle; text-align: center;"><span class="pdf-status-tag status-${item.status.replace(/ /g, '-')}">${item.status}</span></td>
                <td style="padding: 8px; vertical-align: middle; border-bottom: 1px dotted #ccc;"></td>
                <td style="padding: 8px; vertical-align: middle; border-bottom: 1px dotted #ccc;"></td>
                <td style="padding: 8px; vertical-align: middle; text-align: center;"><img src="${qrCodeMap[item.id]}" style="width: 80px; height: 80px;"></td>
            </tr>`
        ).join('');

        const previewContent = document.getElementById('pdf-preview-content');
        previewContent.innerHTML = `
            <div class="pdf-preview-page">
                <div class="pdf-preview-page-content">
                    <h1 style="color: #004346; font-family: 'Lora', serif;">Interne Werklijst</h1>
                    <div style="font-size: 0.8em; color: #555; padding-bottom: 1rem; border-bottom: 1px solid #ccc;">${filterSummary}</div>
                    <table style="width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 0.8rem;">
                        <thead>
                            <tr style="background-color: #f2f2f2; text-align: left;">
                                <th style="padding: 8px; width: 5%;">Villa</th>
                                <th style="padding: 8px; width: 35%;">Omschrijving</th>
                                <th style="padding: 8px; width: 12%;">Status</th>
                                <th style="padding: 8px; width: 28%;">Gebruikt Materiaal</th>
                                <th style="padding: 8px; width: 8%;">Paraaf</th>
                                <th style="padding: 8px; width: 12%;">QR</th>
                            </tr>
                        </thead>
                        <tbody>${tableRowsHTML}</tbody>
                    </table>
                </div>
            </div>`;

        controls.innerHTML = `
            <button id="pdf-download-btn" class="btn btn-approve"><i class="fa-solid fa-download"></i> Download PDF</button>
            <button id="pdf-cancel-btn" class="btn btn-secondary">Annuleren</button>
        `;

        document.getElementById('pdf-download-btn').onclick = () => {
            showLoader('PDF downloaden...');
            const contentToPrint = document.getElementById('pdf-preview-content');
            controls.style.display = 'none';
            html2pdf().from(contentToPrint).set({
                margin: 15, filename: `Interne_Werklijst_${new Date().toISOString().split('T')[0]}.pdf`,
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2 },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
            }).save().then(() => {
                previewOverlay.classList.add('hidden');
                hideLoader();
            });
        };
        document.getElementById('pdf-cancel-btn').onclick = () => previewOverlay.classList.add('hidden');

    } catch (error) {
        console.error("Fout bij genereren interne werklijst:", error);
        showToast('Fout bij genereren werklijst. Controleer de console.', 'error');
        previewOverlay.classList.add('hidden');
    }
}


/**
 * Genereert een professioneel jaarrapport voor een specifieke villa.
 */
async function generateVillaReportPDF(villaNr) {
    const villa = DB.villas.find(v => v.nr === villaNr);
    const owner = DB.owners.find(o => o.id === villa.ownerId);
    if (!villa) { showToast(`Villa ${villaNr} niet gevonden.`, 'error'); return; }

    const previewOverlay = document.getElementById('pdf-preview-overlay');
    previewOverlay.classList.remove('hidden');
    previewOverlay.innerHTML = `
        <div id="pdf-preview-controls">
            <div class="spinner"></div>
            <p>Jaarrapport genereren...</p>
        </div>
        <div id="pdf-preview-content"></div>`;
    
    const currentYear = new Date().getFullYear();
    const inspectionsThisYear = DB.inspections.filter(i => i.villaNr === villaNr && new Date(i.date).getFullYear() === currentYear);
    const materialsThisYear = DB.materials.filter(m => m.villaNr === villaNr && new Date(m.date).getFullYear() === currentYear);

    const completedInspections = inspectionsThisYear.filter(i => i.status === 'Afgerond');
    const openInspections = inspectionsThisYear.filter(i => i.status !== 'Afgerond');
    const totalCosts = inspectionsThisYear.reduce((sum, i) => sum + (i.cost || 0), 0);
    
    const formatDate = (dateString) => new Date(dateString).toLocaleDateString('nl-NL');
    const logoHTML = DB.settings.parkLogo ? `<img src="${DB.settings.parkLogo}" style="max-height: 40px; margin-bottom: 1rem;">` : '';
    
    let reportHTML = `
        <div class="pdf-preview-page" style="display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;">
            <div class="pdf-preview-page-content" style="display: flex; flex-direction: column; justify-content: center; align-items: center; width:100%; height:100%;">
                <div style="padding: 3rem 4rem; width: 90%; display: flex; flex-direction: column; justify-content: center; align-items: center; flex-grow: 0.5;">
                    ${logoHTML}
                    <h1 style="color: #004346; font-size: 2.5rem; margin:0; font-family: 'Lora', serif;">Jaarrapport ${currentYear}</h1>
                    <h2 style="font-size: 1.8rem; margin-top: 1rem; font-weight: normal; font-family: 'Lora', serif;">Villa ${villa.nr} (${villa.type})</h2>
                    <div style="flex-grow: 1;"></div>
                    <p style="font-size: 1.1rem; margin-top: 3rem;">Voorbereid voor:</p>
                    <p style="font-size: 1.3rem; font-weight: bold; margin-bottom: 2rem;">${owner ? owner.name : 'N.v.t.'}</p>
                </div>
            </div>
            <p style="position: absolute; bottom: 15mm; left: 15mm; font-size: 0.8rem; color: #888;">${DB.settings.parkName} | Rapportagedatum: ${new Date().toLocaleDateString()}</p>
        </div>

        <div class="pdf-preview-page">
            <div class="pdf-preview-page-content">
                <h2 style="color: #004346; border-bottom: 2px solid #333; padding-bottom: 10px; font-family: 'Lora', serif;">Samenvatting ${currentYear}</h2>
                <div style="display: flex; justify-content: space-around; margin-top: 3rem; text-align: center;">
                    <div style="padding: 1rem;"><div style="font-size: 3rem; font-weight: bold; color: #778A35;">${completedInspections.length}</div><p>Afgeronde Taken</p></div>
                    <div style="padding: 1rem;"><div style="font-size: 3rem; font-weight: bold; color: #C14953;">${openInspections.length}</div><p>Openstaande Punten</p></div>
                    <div style="padding: 1rem;"><div style="font-size: 3rem; font-weight: bold; color: #004346;">&euro; ${totalCosts.toFixed(2).replace('.',',')}</div><p>Geregistreerde Kosten</p></div>
                </div>
                ${villa.notes ? `<div style="margin-top: 4rem; border-top: 1px solid #ccc; padding-top: 1rem;"><h3 style="font-family: 'Lora', serif;">Algemene Villa Notities</h3><p style="white-space: pre-wrap;">${villa.notes}</p></div>` : ''}
            </div>
        </div>
    `;

    const createTablePage = (title, headers, rows) => {
        return `
        <div class="pdf-preview-page">
            <div class="pdf-preview-page-content">
                <h2 style="color: #004346; border-bottom: 2px solid #333; padding-bottom: 10px; font-family: 'Lora', serif;">${title}</h2>
                <table style="width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 0.8rem;">
                    <thead><tr style="background-color: #f2f2f2; text-align: left;">${headers}</tr></thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        </div>`;
    };

    if (completedInspections.length > 0) {
        const headers = `<th style="padding: 8px;">Datum</th><th style="padding: 8px;">Omschrijving</th><th style="padding: 8px;">Kosten</th>`;
        const rows = completedInspections.map(i => `<tr style="border-top: 1px solid #eee; page-break-inside: avoid;"><td style="padding: 8px;">${formatDate(i.date)}</td><td style="padding: 8px;">${i.description}</td><td style="padding: 8px;">&euro; ${i.cost.toFixed(2).replace('.',',')}</td></tr>`).join('');
        reportHTML += createTablePage('Afgeronde Werkzaamheden', headers, rows);
    }
    
    if (openInspections.length > 0) {
        const headers = `<th style="padding: 8px;">Datum</th><th style="padding: 8px;">Omschrijving</th><th style="padding: 8px;">Status</th><th style="padding: 8px;">Prioriteit</th>`;
        const rows = openInspections.map(i => `<tr style="border-top: 1px solid #eee; page-break-inside: avoid;"><td style="padding: 8px;">${formatDate(i.date)}</td><td style="padding: 8px;">${i.description}</td><td style="padding: 8px;">${i.status}</td><td style="padding: 8px;">${i.priority}</td></tr>`).join('');
        reportHTML += createTablePage('Openstaande Punten', headers, rows);
    }

    if (materialsThisYear.length > 0) {
        const headers = `<th style="padding: 8px;">Datum</th><th style="padding: 8px;">Aantal</th><th style="padding: 8px;">Omschrijving</th>`;
        const rows = materialsThisYear.map(m => `<tr style="border-top: 1px solid #eee; page-break-inside: avoid;"><td style="padding: 8px;">${formatDate(m.date)}</td><td style="padding: 8px;">${m.quantity}</td><td style="padding: 8px;">${m.description}</td></tr>`).join('');
        reportHTML += createTablePage('Geregistreerd Materiaalverbruik', headers, rows);
    }
    
    document.getElementById('pdf-preview-content').innerHTML = reportHTML;

    const controls = document.getElementById('pdf-preview-controls');
    controls.innerHTML = `
        <button id="pdf-download-btn" class="btn btn-approve"><i class="fa-solid fa-download"></i> Download PDF</button>
        <button id="pdf-cancel-btn" class="btn btn-secondary">Annuleren</button>
    `;

    document.getElementById('pdf-download-btn').onclick = () => {
        showLoader('PDF downloaden...');
        const contentToPrint = document.getElementById('pdf-preview-content');
        controls.style.display = 'none';
        html2pdf().from(contentToPrint).set({
            margin: 0, filename: `Jaarrapport_${currentYear}_Villa_${villa.nr}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
            pagebreak: { mode: 'css', after: '.pdf-preview-page' }
        }).save().then(() => {
            previewOverlay.classList.add('hidden');
            hideLoader();
        });
    };
    document.getElementById('pdf-cancel-btn').onclick = () => previewOverlay.classList.add('hidden');
}

// --- FEEDBACK PORTAL ---
function renderFeedbackPortal(workOrderId) {
    const container = document.getElementById('feedback-portal-container');
    const inspection = DB.inspections.find(i => i.id === workOrderId);

    if (!inspection) { container.innerHTML = `<div class="portal-card"><p>Werkbon niet gevonden. Controleer de link of neem contact op.</p></div>`; return; }
    if (inspection.status !== 'Open' && inspection.status !== 'In Behandeling') { container.innerHTML = `<div class="portal-card"><p>Deze taak is al afgerond of staat in de controle-fase en kan niet meer worden bewerkt.</p></div>`; return; }

    portalPhotos = []; // Reset foto's bij het laden
    container.innerHTML = `
        <div class="portal-header"><i class="fa-solid fa-check-to-slot"></i><h1>Taak Afronden</h1></div>
        <div class="portal-card">
            <h2>Werkbon: ${inspection.id}</h2>
            <div class="info-grid">
                <strong>Locatie:</strong> <span>Villa ${inspection.villaNr}</span>
                <strong>Omschrijving:</strong> <span>${inspection.description}</span>
            </div>
        </div>
        <div class="portal-card">
            <h2>Feedback & Foto's</h2>
            <label for="portal-notes">Notities (optioneel)</label>
            <textarea id="portal-notes" rows="4" placeholder="bv. Werkzaamheden uitgevoerd. Alles functioneert weer naar behoren."></textarea>
            <label style="margin-top: 1rem;">Foto's 'Na' (optioneel)</label>
            <label for="photo-upload-input" id="portal-photo-upload-label"><i class="fa-solid fa-camera"></i> Klik hier om foto's toe te voegen</label>
            <div id="portal-photo-preview"></div>
        </div>
        <div class="portal-actions">
            <button id="portal-finish-btn" class="btn btn-primary"><i class="fa-solid fa-flag-checkered"></i> Taak Afronden & Terugmelden</button>
        </div>
    `;

    document.getElementById('portal-finish-btn').addEventListener('click', () => {
        inspection.contractorNotes = document.getElementById('portal-notes').value;
        inspection.photos.after = [...(inspection.photos.after || []), ...portalPhotos];
        inspection.status = 'Te Controleren';
        saveDatabase();
        container.innerHTML = `<div class="portal-card" style="text-align: center;"><h2><i class="fa-solid fa-circle-check" style="color:var(--green-ok);"></i> Bedankt!</h2><p>De taak is succesvol afgerond en teruggemeld voor controle.</p><p>U kunt dit venster nu sluiten.</p></div>`;
    });
}

function renderPortalPhotoPreview() {
    const container = document.getElementById('portal-photo-preview');
    if (!container) return;
    container.innerHTML = portalPhotos.map(url => 
        `<div class="portal-photo-thumbnail" style="background-image: url('${url}')"></div>`
    ).join('');
}

// --- CONTROLE FLOW MODALS ---
function openRejectModal(inspectionId) {
    const inspection = DB.inspections.find(i => i.id === inspectionId);
    if (!inspection) return;
    const content = `<form id="modal-form"><p>U staat op het punt de taak "<strong>${inspection.description}</strong>" af te keuren.</p><label for="modal-reject-reason">Reden van afkeuring</label><textarea id="modal-reject-reason" rows="4" placeholder="bv. Lekkage is nog niet volledig verholpen." required></textarea></form>`;
    showModal('Taak Afkeuren', content, { saveText: 'Afkeuren & Heropenen' });
    document.getElementById('modal-save-btn').onclick = () => {
        const reason = document.getElementById('modal-reject-reason').value;
        if (!reason) { showToast('Reden is verplicht.', 'error'); return; }
        inspection.status = 'Open'; // Zet status terug naar Open
        inspection.managerNotes = (inspection.managerNotes ? inspection.managerNotes + '\n--- AFGEKEURD ---\n' : '--- AFGEKEURD ---\n') + reason;
        saveDatabase();
        closeModal();
        const activeTab = document.querySelector('.dossier-tab-btn.active')?.dataset.tab || 'tab-cockpit';
        if(document.getElementById('page-villa-detail').classList.contains('active')) { showVillaDetail(inspection.villaNr, document.getElementById('back-button').dataset.origin, activeTab); } else { renderWerkoverzichtList(); }
        showToast('Taak afgekeurd en opnieuw geopend.', 'success');
    };
}

function openManagerNoteModal(inspectionId) {
    const inspection = DB.inspections.find(i => i.id === inspectionId);
    if (!inspection) return;
    const content = `<form id="modal-form"><p>Voeg een interne notitie toe aan "<strong>${inspection.description}</strong>". De status blijft ongewijzigd.</p><label for="modal-manager-note">Notitie</label><textarea id="modal-manager-note" rows="4" required></textarea></form>`;
    showModal('Interne Notitie Toevoegen', content, { saveText: 'Notitie Opslaan' });
    document.getElementById('modal-save-btn').onclick = () => {
        const note = document.getElementById('modal-manager-note').value;
        if (!note) { showToast('Notitie mag niet leeg zijn.', 'error'); return; }
        inspection.managerNotes = (inspection.managerNotes ? inspection.managerNotes + '\n---\n' : '') + note;
        saveDatabase();
        closeModal();
        const activeTab = document.querySelector('.dossier-tab-btn.active')?.dataset.tab || 'tab-cockpit';
        if(document.getElementById('page-villa-detail').classList.contains('active')) { showVillaDetail(inspection.villaNr, document.getElementById('back-button').dataset.origin, activeTab); } else { renderWerkoverzichtList(); }
        showToast('Notitie opgeslagen.', 'success');
    };
}
function openConfirmModal(message, onConfirm) {
    showModal('Bevestiging', `<p>${message}</p>`, { saveText: 'Ja, doorgaan' });
    document.getElementById('modal-save-btn').onclick = () => {
        closeModal();
        onConfirm();
    };
}

// --- SORTEER FUNCTIES ---

function handleWerkoverzichtSort(sortControl) {
    werkoverzichtSortState.date = werkoverzichtSortState.date === 'desc' ? 'asc' : 'desc';
    sortControl.className = `fa-solid ${werkoverzichtSortState.date === 'desc' ? 'fa-arrow-down-9-1' : 'fa-arrow-up-1-9'} sort-control`;
    renderWerkoverzichtList();
}

function handleVillaDetailSort(listId, sortType, sortControl) {
    if (!villaDetailSortState[listId]) {
        villaDetailSortState[listId] = { currentSort: 'date', date: 'desc' };
    }
    
    const state = villaDetailSortState[listId];
    
    if (sortType === 'date') {
        state.currentSort = 'date';
        state.date = (state.date === 'desc') ? 'asc' : 'desc';
        sortControl.className = `fa-solid ${state.date === 'desc' ? 'fa-arrow-down-9-1' : 'fa-arrow-up-1-9'} sort-control`;
    } else if (sortType === 'status') {
        state.currentSort = 'status';
    }
    
    const villaNr = parseInt(document.querySelector('.dossier-context-header h2').textContent.replace('Villa ', ''));
    let items;
    let isInspection = true;

    switch (listId) {
        case 'active-inspections-list': items = DB.inspections.filter(i => i.villaNr === villaNr && i.status !== 'Afgerond'); break;
        case 'pending-materials-list': items = DB.materials.filter(m => m.villaNr === villaNr && m.status === 'Te verwerken'); isInspection = false; break;
        case 'completed-inspections-list': items = DB.inspections.filter(i => i.villaNr === villaNr && i.status === 'Afgerond'); break;
        case 'processed-materials-list': items = DB.materials.filter(m => m.villaNr === villaNr && m.status === 'Verwerkt'); isInspection = false; break;
    }
    
    const listElement = document.getElementById(listId);
    if (listElement) {
        listElement.innerHTML = isInspection 
            ? renderSortedInspections(listId, items)
            : renderSortedMaterials(listId, items);
    }
}

function renderSortedInspections(listId, items) {
    if (items.length === 0) return `<div class="empty-state-container"><i class="fa-solid fa-check-circle"></i><h4>Alles op orde</h4><p>Geen items in deze sectie.</p></div>`;

    const state = villaDetailSortState[listId];
    const priorityOrder = { 'Hoog': 1, 'Normaal': 2, 'Laag': 3 };
    const statusOrder = { 'In Behandeling': 1, 'Te Controleren': 2, 'Open': 3, 'Afgerond': 4 };

    let sortedItems = [...items];

    if (state && state.currentSort === 'status') {
        sortedItems.sort((a, b) => {
            const statusDiff = statusOrder[a.status] - statusOrder[b.status];
            if (statusDiff !== 0) return statusDiff;
            return priorityOrder[a.priority] - priorityOrder[b.priority];
        });
    } else { // Default sort by date
        const direction = (state && state.date === 'asc') ? 1 : -1;
        sortedItems.sort((a, b) => direction * (new Date(b.date) - new Date(a.date)));
    }
    
    return sortedItems.map(renderInspectionItemHTML).join('');
}

function renderSortedMaterials(listId, items) {
    if (items.length === 0) return `<div class="empty-state-container"><i class="fa-solid fa-check-circle"></i><h4>Alles op orde</h4><p>Geen items in deze sectie.</p></div>`;

    const state = villaDetailSortState[listId];
    
    let sortedItems = [...items];

    const direction = (state && state.date === 'asc') ? 1 : -1;
    sortedItems.sort((a, b) => direction * (new Date(b.date) - new Date(a.date)));
    
    return sortedItems.map(renderMaterialLogItemHTML).join('');
}