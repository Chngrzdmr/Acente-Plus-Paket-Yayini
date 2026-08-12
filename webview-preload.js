// Preload script for Tramer webviews
(function(){
    try {
        const DARK_CSS = `
            :root { color-scheme: dark; --acente-bg: #121213; --acente-text: #e6e6e6; --acente-accent: #3391ff; }
            html, body { background: var(--acente-bg) !important; color: var(--acente-text) !important; }
            a { color: #3391ff !important; }
            input, textarea, select, button, .form-control { background: #151618 !important; color: #e8e6e3 !important; border-color: #2b2b2b !important; caret-color: #e8e6e3 !important; }
            .navbar-default .navbar-nav > li > a, .navbar-default .navbar-brand, .navbar-default .user-code, .navbar-default .nav--quick a { color: #e8e6e3 !important; }
            .dropdown-menu, .ui-menu, .contextMenu { background-color: #0f1416 !important; border: 1px solid #2b2b2b !important; }
            .dropdown-menu li a, .dropdown-menu a { color: #e8e6e3 !important; background: transparent !important; }
            .dropdown-menu li:hover > a, .dropdown-menu li:focus > a, .dropdown-menu .active > a, .dropdown.open > a, .dropdown.show > a {
                background: linear-gradient(90deg, rgba(255,255,255,0.06), rgba(255,255,255,0.03)) !important;
                color: #ffffff !important;
                box-shadow: 0 6px 18px rgba(0,0,0,0.55) inset !important;
                border-left: 4px solid var(--acente-accent) !important;
            }
            .navbar-default .navbar-nav > li:hover > a {
                background: rgba(255,255,255,0.04) !important;
                color: #ffffff !important;
                outline: 2px solid rgba(51,145,255,0.10) !important;
            }
            .dropdown-menu { box-shadow: 0 8px 28px rgba(0,0,0,0.7) !important; }
            body .dropdown-menu li:hover > a, body .dropdown-menu li:focus > a { background-color: rgba(255,255,255,0.08) !important; color: #ffffff !important; }
            .navbar .fa, .dropdown-menu .fa { filter: none !important; color: #cfd6da !important; }

            /* Tramer-specific aggressive overrides to cover remaining elements */
            .container, .panel, .portlet, .card, .modal-content, .ui-widget, .dataTables_wrapper, table, th, td, .result, .search-result, .info-panel {
                background-color: #0f1213 !important; color: #e6e6e6 !important; border-color: #222428 !important;
            }
            table th, table td { background: transparent !important; color: #e6e6e6 !important; }
            .list-group-item, .panel-title, h1, h2, h3, h4, h5, h6, label, .field-label { color: #e6e6e6 !important; }
            .btn, .button, .ui-button { background-color: #1a1c1d !important; color: #e6e6e6 !important; border-color: #2b2b2b !important; }
            input[type="text"], input[type="password"], textarea, select, .form-control { background-color: #131516 !important; color: #e6e6e6 !important; border-color: #2b2b2b !important; }
            .navbar, .navbar-default, header, .topbar { background-color: #0e0f10 !important; color: #e6e6e6 !important; }
            .dropdown, .dropdown-menu, .contextMenu, .ui-menu { background-color: #0e1213 !important; }
            a, a * { color: #4aa3ff !important; }
            .fa, i, svg { color: #cfd6da !important; filter: none !important; }
            img, svg { opacity: 0.98 !important; }
            /* Reset potential inline background images colors that interfere */
            [style*="background"] { background-color: transparent !important; }
            /* force form placeholders readable */
            ::-webkit-input-placeholder { color: #9aa0a6 !important; }
            ::-moz-placeholder { color: #9aa0a6 !important; }
            :-ms-input-placeholder { color: #9aa0a6 !important; }
            /* lighten focus outlines */
            :focus { outline: 2px solid rgba(51,145,255,0.14) !important; box-shadow: none !important; }

            /* Colorbox Modal Details - Double-line Auto Wrap (No Horizontal Scroll) */
            #colorbox, #cboxContent, #cboxLoadedContent, #cboxWrapper { max-width: 98vw !important; }
            #cboxLoadedContent, #cboxLoadedContent table, #cboxLoadedContent td, #cboxLoadedContent th, #cboxLoadedContent div, #cboxLoadedContent p {
                white-space: normal !important;
                word-break: break-word !important;
                word-wrap: break-word !important;
                overflow-wrap: break-word !important;
            }
        `;

        function removeDarkReaderStylesInDoc(doc){
            try{
                if(!doc) return;
                // remove style tags injected by DarkReader
                var drStyles = doc.querySelectorAll('style[class^="darkreader"], style[class*="darkreader"], style.darkreader');
                drStyles && drStyles.forEach && drStyles.forEach(function(st){ try{ st.remove(); }catch(e){} });
                // remove darkreader-* classes on html/body
                try {
                    [doc.documentElement, doc.body].forEach(function(el){
                        if(!el || !el.classList) return;
                        Array.from(el.classList).filter(c => c && c.indexOf('darkreader')===0).forEach(function(c){ try{ el.classList.remove(c); }catch(e){} });
                    });
                } catch(e){}
            } catch(e){}
        }
            window.addEventListener('message', function(ev){
                try {
                    var d = ev.data || {};
                    if (d && d.type === 'acente-dark-toggle') {
                        var prefer = d.prefer || null;
                        if (d.enabled) {
                            if (prefer === 'acente-css') {
                                // force our CSS-based apply (skip DarkReader enable)
                                try { removeDarkReaderStylesInDoc(document); } catch(e){}
                                try {
                                    if (!document.getElementById('acente-dark-style')) {
                                        const s = document.createElement('style');
                                        s.id = 'acente-dark-style';
                                        s.type = 'text/css';
                                        s.appendChild(document.createTextNode(DARK_CSS));
                                        (document.head || document.documentElement).appendChild(s);
                                    }
                                } catch(e){}
                                return;
                            }
                            apply();
                        } else {
                            remove();
                            // attempt to clean same-origin iframes
                            try {
                                var ifr = document.querySelectorAll('iframe');
                                for (var k=0;k<ifr.length;k++){
                                    try{ removeDarkReaderStylesInDoc(ifr[k].contentDocument || (ifr[k].contentWindow && ifr[k].contentWindow.document)); }catch(e){}
                                }
                            } catch(e){}
                        }
                    }
                } catch(e){}
            });
        async function apply() {
            try {
                // prefer DarkReader if available (do not remove existing extension styles here)
                var DR = await ensureDarkReader();
                if (DR) {
                    try {
                        if (!DR.isEnabled || !DR.isEnabled()) {
                            try { DR.enable({brightness:100, contrast:100, sepia:0}, {mode:'dynamic'}); return; } catch(e){}
                        } else {
                            return; // already enabled
                        }
                    } catch(e){}
                }
                // fallback: inject our css if not already present
                if (document.getElementById('acente-dark-style')) return;
                const s = document.createElement('style');
                s.id = 'acente-dark-style';
                s.type = 'text/css';
                s.appendChild(document.createTextNode(DARK_CSS));
                (document.head || document.documentElement).appendChild(s);
            } catch(e) { }
        }

        async function remove() {
            try {
                // try DarkReader.disable first
                var DR = await ensureDarkReader();
                if (DR) {
                    try { DR.disable(); } catch(e){}
                }
            } catch(e){}
            try { 
                var s = document.getElementById('acente-dark-style'); if (s) s.remove(); 
            } catch(e) {}
            try { removeDarkReaderStylesInDoc(document); } catch(e) {}
        }

        apply();

        function tryInjectIframe(iframe){
            try {
                var doc = iframe.contentDocument || iframe.contentWindow.document;
                if (!doc) return;
                if (doc.getElementById('acente-dark-style')) return;
                var s2 = document.createElement('style');
                s2.id = 'acente-dark-style';
                s2.appendChild(document.createTextNode(DARK_CSS));
                (doc.head || doc.documentElement).appendChild(s2);
                // remove darkreader styles from this iframe too
                try { removeDarkReaderStylesInDoc(doc); } catch(e){}
            } catch(e) { return; }
        }

        var iframes = document.querySelectorAll('iframe');
        for (var i=0;i<iframes.length;i++) tryInjectIframe(iframes[i]);
        // also ensure DarkReader styles are removed from existing iframes
        try { for (var j=0;j<iframes.length;j++){ try{ removeDarkReaderStylesInDoc(iframes[j].contentDocument || (iframes[j].contentWindow && iframes[j].contentWindow.document)); }catch(e){} } } catch(e){}

        var mo = new MutationObserver(function(mutations){
            mutations.forEach(function(m){
                m.addedNodes && m.addedNodes.forEach(function(node){
                    if (node && node.tagName === 'IFRAME'){
                        node.addEventListener('load', function(){ tryInjectIframe(node); });
                        tryInjectIframe(node);
                    }
                });
            });
        });
        try { mo.observe(document.documentElement || document.body, {childList:true, subtree:true}); } catch(e){}

        // Listen for postMessage toggles from host
        window.addEventListener('message', function(ev){
            try {
                var d = ev.data || {};
                if (d && d.type === 'acente-dark-toggle') {
                    if (d.enabled) apply(); else {
                        remove();
                        // attempt to clean same-origin iframes
                        try {
                            var ifr = document.querySelectorAll('iframe');
                            for (var k=0;k<ifr.length;k++){
                                try{ removeDarkReaderStylesInDoc(ifr[k].contentDocument || (ifr[k].contentWindow && ifr[k].contentWindow.document)); }catch(e){}
                            }
                        } catch(e){}
                    }
                }
            } catch(e){}
        });

        // Vehicle History Analysis listener
        try {
            const { ipcRenderer } = require('electron');
            
            function extractColorboxData() {
                var detail = {};
                var table = document.querySelector('#sorguAracDetayModel, table[name="sorguAracDetayModels"], #cboxLoadedContent table');
                if (!table) return detail;

                var rows = Array.from(table.querySelectorAll('tr'));
                for (var r = 0; r < rows.length; r++) {
                    var row = rows[r];
                    var thElements = Array.from(row.querySelectorAll('th'));
                    if (thElements.length > 0) {
                        var nextDataRow = null;
                        for (var d = r + 1; d < rows.length; d++) {
                            if (rows[d].querySelectorAll('td').length > 0) {
                                nextDataRow = rows[d];
                                break;
                            }
                        }
                        if (nextDataRow) {
                            var tdElements = Array.from(nextDataRow.querySelectorAll('td'));
                            thElements.forEach((th, idx) => {
                                var key = th.textContent.trim().replace(/:$/, '').trim();
                                var val = tdElements[idx] ? tdElements[idx].textContent.trim() : '';
                                if (key) detail[key] = val;
                            });
                        }
                    }
                }

                if (Object.keys(detail).length === 0) {
                    var theadThs = Array.from(table.querySelectorAll('thead th'));
                    var tbodyTds = Array.from(table.querySelectorAll('tbody td'));
                    if (theadThs.length > 0 && tbodyTds.length > 0) {
                        theadThs.forEach((th, idx) => {
                            var key = th.textContent.trim().replace(/:$/, '').trim();
                            var val = tbodyTds[idx] ? tbodyTds[idx].textContent.trim() : '';
                            if (key) detail[key] = val;
                        });
                    }
                }

                if (Object.keys(detail).length === 0) {
                    var tds = Array.from(table.querySelectorAll('td'));
                    for (var i = 0; i < tds.length; i += 2) {
                        var key = tds[i] ? tds[i].textContent.trim().replace(/:$/, '').trim() : '';
                        var val = tds[i+1] ? tds[i+1].textContent.trim() : '';
                        if (key && val && key.length < 50) {
                            detail[key] = val;
                        }
                    }
                }

                return detail;
            }

            function waitForColorboxContent(timeoutMs) {
                return new Promise((resolve) => {
                    var start = Date.now();
                    var timer = setInterval(() => {
                        var cbox = document.getElementById('cboxLoadedContent') || document.querySelector('.colorbox') || document.getElementById('colorbox');
                        if (cbox) {
                            var table = cbox.querySelector('table');
                            if (table) {
                                var dataDetail = extractColorboxData();
                                if (dataDetail['Şasi No'] || dataDetail['Motor No'] || Object.keys(dataDetail).length > 2) {
                                    clearInterval(timer);
                                    resolve(dataDetail);
                                    return;
                                }
                            }
                        }

                        if (Date.now() - start > timeoutMs) {
                            clearInterval(timer);
                            resolve({});
                        }
                    }, 100);
                });
            }

            ipcRenderer.on('request-vehicle-history-analysis', async () => {
                try {
                    var table = document.querySelector('#policeModel, table[name="policeModels"], .ajaxTable table, #command table, table');
                    if (!table) {
                        ipcRenderer.sendToHost('vehicle-history-analysis-debug', { found: false, maxRows: 0, allTableCount: document.querySelectorAll('table').length });
                        ipcRenderer.sendToHost('vehicle-history-analysis-response', []);
                        return;
                    }
                    var rows = Array.from(table.querySelectorAll('tbody tr')).filter(tr => {
                        return tr.querySelectorAll('td').length > 0;
                    });
                    if (rows.length === 0) {
                        ipcRenderer.sendToHost('vehicle-history-analysis-debug', { found: false, maxRows: 0, allTableCount: 1 });
                        ipcRenderer.sendToHost('vehicle-history-analysis-response', []);
                        return;
                    }

                    ipcRenderer.sendToHost('vehicle-history-analysis-debug', { found: true, maxRows: rows.length, allTableCount: document.querySelectorAll('table').length });

                    var results = [];
                    var total = rows.length;

                    for (var i = total - 1; i >= 0; i--) {
                        var row = rows[i];
                        var cells = row.querySelectorAll('td');
                        if (cells.length === 0) continue;

                        var currentProgress = total - i;
                        ipcRenderer.sendToHost('vehicle-history-analysis-progress', { current: currentProgress, total: total });

                        // Satırı görünür kılmak için kaydır
                        row.scrollIntoView({ block: 'center', inline: 'nearest' });
                        await new Promise(r => setTimeout(r, 100));

                        // 1. Satır üzerinde yerel çift tıklama (dblclick) event'i tetikle
                        row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

                        // 2. Yedek Plan (Fallback): Eğer 350ms içinde Colorbox açılmazsa, detay linkini doğrudan tetikle
                        await new Promise(r => setTimeout(r, 350));
                        var cbox = document.getElementById('cboxLoadedContent') || document.querySelector('.colorbox') || document.getElementById('colorbox');
                        if (!cbox || !cbox.querySelector('table')) {
                            var aracLink = row.querySelector('a[href*="aracDetay"], a[title*="Araç"], a[href*="aracGörüntüle"]');
                            if (aracLink) {
                                aracLink.click();
                            } else {
                                var viewLink = row.querySelector('a[href*="police/detay"], a.act-link, a.js-link--view');
                                if (viewLink) viewLink.click();
                            }
                        }

                        var detailData = await waitForColorboxContent(8000);

                        var rowCells = {};
                        try {
                            var rawAll = Array.from(cells).map(c => (c.innerText || c.textContent || '').trim());
                            rowCells.sirket = rawAll[0] || '';
                            rowCells.policeNo = rawAll[2] || '';
                            rowCells.yenilemeNo = rawAll[3] || '';
                            rowCells.urun = rawAll[4] || '';
                            rowCells.zeyilTuru = rawAll[7] || '';
                            rowCells.tanzim = rawAll[9] || '';
                            rowCells.policeBaslama = rawAll[10] || '';
                            rowCells.policeBitis = rawAll[11] || '';
                            rowCells.zeyilBaslama = rawAll[13] || '';
                            rowCells.hasar = rawAll[14] || '';
                            rowCells.rawAll = rawAll;
                        } catch(e) {}

                        ipcRenderer.sendToHost('vehicle-history-analysis-debug', {
                            phase: 'detail',
                            rowIdx: i,
                            konuAdi: detailData['Konu Adı'] || detailData['Ürün'] || rowCells.urun || '',
                            kimlikNo: detailData['Sigortalı Kimlik No'] || '',
                            adSoyad: detailData['Ad Soyad'] || detailData['Müşteri Adı'] || '',
                            plaka: (detailData['Plaka İl Kodu'] || '') + ' ' + (detailData['Plaka No'] || ''),
                            marka: detailData['Araç Markası'] || '',
                            detail: detailData,
                            rowCells: rowCells
                        });

                        results.push({
                            rowIndex: i,
                            rowCells: rowCells,
                            detail: detailData
                        });

                        var closeBtn = document.querySelector('#cboxClose, .cboxClose');
                        if (closeBtn) closeBtn.click();
                        
                        await new Promise(r => setTimeout(r, 600));
                    }

                    results.sort((a, b) => b.rowIndex - a.rowIndex);
                    ipcRenderer.sendToHost('vehicle-history-analysis-response', results);

                } catch(err) {
                    console.error('Analysis error:', err);
                    ipcRenderer.sendToHost('vehicle-history-analysis-response', []);
                }
            });
        } catch(e) { console.error('History analysis init error:', e); }

    } catch(e) { console.error('webview-preload error', e); }
})();
