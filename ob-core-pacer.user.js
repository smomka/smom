// ==UserScript==
// @name         OB Core Pacer v10.2
// @namespace    http://tampermonkey.net/
// @version      10.2
// @description  OB Core TPH with Support Hours (Pick 100250, Pack 100245) + Path Breakdown
// @author       Amazon FC Tools
// @match        https://fclm-portal.amazon.com/ppa/inspect/node*
// @grant        none
// @downloadURL  https://gist.githubusercontent.com/YOURUSERNAME/GISTID/raw/ob-core-pacer.user.js
// @updateURL    https://gist.githubusercontent.com/YOURUSERNAME/GISTID/raw/ob-core-pacer.user.js
// ==/UserScript==

(function() {
    'use strict';

    /*
    ╔═══════════════════════════════════════════════════════════════╗
    ║                    OB CORE PACER v10.2                         ║
    ╠═══════════════════════════════════════════════════════════════╣
    ║  PICK TPH = Pick Qty / (Pick Hrs + Pick Support Hrs)          ║
    ║  PACK TPH = Ship Qty / (Pack Hrs + Ship Hrs + Pack Support)   ║
    ║  OB CORE TPH = Ship Qty / (All Hours Combined)                ║
    ║                                                               ║
    ║  Process IDs:                                                 ║
    ║  - Pick:         100008                                       ║
    ║  - Pick Support: 100250                                       ║
    ║  - Pack:         100054                                       ║
    ║  - Ship:         100131                                       ║
    ║  - Pack Support: 100245                                       ║
    ║  - Lead/PA:      100244                                       ║
    ╚═══════════════════════════════════════════════════════════════╝
    */

    // ==================== CONFIG ====================
    const CONFIG = {
        DEBUG: true,
        OB_CORE_GOAL: 120,
        REBIN_GOAL: 300,
        
        GOALS: {
            'PPORDERPICKVNA': 150,
            'PPORDERPICKVNARAPID': 150,
            'PPORDERPICKVNAEXPRESS': 150,
            'PPPICKTOREBIN': 300,
            'PPPICKTOREBINEXPRESS': 300,
            'PPREBINHOTPICK': 300,
            'PPSPLITDEMAND': 200,
            'PPSINGLEDGRAPID': 200,
            'PPSINGLEDG': 200,
            'PPSINGLE': 200
        },
        
        PROCESS: {
            PICK: '100008',
            PICK_SUPPORT: '100250',
            PACK: '100054',
            SHIP: '100131',
            PACK_SUPPORT: '100245',
            LEAD_PA: '100244'
        },
        
        PATHS: {
            VNA: ['PPORDERPICKVNA', 'PPORDERPICKVNARAPID', 'PPORDERPICKVNAEXPRESS'],
            REBIN: ['PPPICKTOREBIN', 'PPPICKTOREBINEXPRESS', 'PPREBINHOTPICK'],
            SINGLE: ['PPSPLITDEMAND', 'PPSINGLEDGRAPID', 'PPSINGLEDG', 'PPSINGLE']
        },
        
        PATH_NAMES: {
            'PPORDERPICKVNA': 'VNA Standard',
            'PPORDERPICKVNARAPID': 'VNA Rapid',
            'PPORDERPICKVNAEXPRESS': 'VNA Express',
            'PPPICKTOREBIN': 'Pick to Rebin',
            'PPPICKTOREBINEXPRESS': 'Rebin Express',
            'PPREBINHOTPICK': 'Rebin Hot Pick',
            'PPSPLITDEMAND': 'Split Demand',
            'PPSINGLEDGRAPID': 'Single DG Rapid',
            'PPSINGLEDG': 'Single DG',
            'PPSINGLE': 'Single'
        }
    };

    // ==================== LOGGER ====================
    const log = (msg, data = null) => {
        if (CONFIG.DEBUG) {
            if (data !== null) {
                console.log(`[OB Core v10.2] ${msg}`, data);
            } else {
                console.log(`[OB Core v10.2] ${msg}`);
            }
        }
    };

    const logError = (msg, error) => {
        console.error(`[OB Core v10.2] ERROR: ${msg}`, error);
    };

    // ==================== UTILITIES ====================
    const delay = ms => new Promise(r => setTimeout(r, ms));
    
    const fmt = (n, d = 0) => {
        if (n === undefined || n === null || isNaN(n)) return '-';
        return n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    };
    
    const calcTPH = (qty, hrs) => hrs > 0 ? qty / hrs : 0;
    const pct = (v, t) => t > 0 ? (v / t) * 100 : 0;
    const goalColor = p => p >= 100 ? '#27ae60' : p >= 80 ? '#f39c12' : '#e74c3c';

    // ==================== URL FUNCTIONS ====================
    function getDateValue(spanType) {
        log(`Getting date for spanType: ${spanType}`);
        
        if (spanType === 'Day') {
            const val = document.querySelector('#startDateDay')?.value;
            log(`Day value: ${val}`);
            return val;
        }
        if (spanType === 'Week') {
            const val = document.querySelector('#startDateWeek')?.value;
            log(`Week value: ${val}`);
            return val;
        }
        if (spanType === 'Intraday') {
            const val = {
                startDate: document.querySelector('#startDateIntraday')?.value,
                startHour: document.querySelector('#startHourIntraday')?.value,
                startMinute: document.querySelector('#startMinuteIntraday')?.value,
                endDate: document.querySelector('#endDateIntraday')?.value,
                endHour: document.querySelector('#endHourIntraday')?.value,
                endMinute: document.querySelector('#endMinuteIntraday')?.value
            };
            log(`Intraday value:`, val);
            return val;
        }
        return null;
    }

    function buildBaseUrl(spanType, dateValue) {
        const url = new URL(window.location.href);
        url.searchParams.set('spanType', spanType);
        url.searchParams.set('maxIntradayDays', '1');
        
        if (spanType === 'Intraday' && dateValue) {
            url.searchParams.set('startDateIntraday', dateValue.startDate);
            url.searchParams.set('startHourIntraday', dateValue.startHour);
            url.searchParams.set('startMinuteIntraday', dateValue.startMinute);
            url.searchParams.set('endDateIntraday', dateValue.endDate);
            url.searchParams.set('endHourIntraday', dateValue.endHour);
            url.searchParams.set('endMinuteIntraday', dateValue.endMinute);
        } else if (spanType === 'Day') {
            url.searchParams.set('startDateDay', dateValue);
        } else if (spanType === 'Week') {
            url.searchParams.set('startDateWeek', dateValue);
        }
        
        return url;
    }

    function buildProcessUrl(baseUrl, processId, withPath = true) {
        const url = new URL(baseUrl.toString());
        url.pathname = url.pathname.replace('inspect/node', 'inspect/process');
        url.searchParams.set('processId', processId);
        
        if (withPath) {
            url.searchParams.set('primaryAttribute', 'PICKING_PROCESS_PATH');
            url.searchParams.set('secondaryAttribute', 'PICKING_PROCESS_PATH');
        } else {
            url.searchParams.set('primaryAttribute', '');
            url.searchParams.set('secondaryAttribute', '');
        }
        
        return url.toString();
    }

    function buildLeadUrl(baseUrl, processId) {
        const url = new URL(baseUrl.toString());
        url.pathname = url.pathname.replace('inspect/node', 'inspect/process');
        url.searchParams.set('processId', processId);
        url.searchParams.set('primaryAttribute', 'job_role');
        url.searchParams.set('secondaryAttribute', '');
        return url.toString();
    }

    // ==================== FETCH PAGE ====================
    async function fetchPage(url, retries = 3) {
        log(`Fetching: ${url}`);
        
        for (let attempt = 0; attempt < retries; attempt++) {
            try {
                const result = await new Promise((resolve, reject) => {
                    const iframe = document.createElement('iframe');
                    iframe.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;';
                    document.body.appendChild(iframe);
                    
                    const timeoutId = setTimeout(() => {
                        log(`Timeout on attempt ${attempt + 1}`);
                        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                        reject(new Error('Timeout'));
                    }, 30000);
                    
                    iframe.onload = async function() {
                        try {
                            await delay(2000);
                            const doc = iframe.contentDocument || iframe.contentWindow.document;
                            
                            if (!doc) {
                                throw new Error('No document in iframe');
                            }
                            
                            log(`Page loaded, title: ${doc.title}`);
                            
                            const clone = doc.documentElement.cloneNode(true);
                            clearTimeout(timeoutId);
                            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                            resolve(clone);
                        } catch (e) {
                            clearTimeout(timeoutId);
                            if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                            reject(e);
                        }
                    };
                    
                    iframe.onerror = function(e) {
                        clearTimeout(timeoutId);
                        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
                        reject(new Error('iframe load error'));
                    };
                    
                    iframe.src = url;
                });
                
                log(`Successfully fetched page`);
                return result;
                
            } catch (e) {
                logError(`Attempt ${attempt + 1} failed`, e);
                if (attempt < retries - 1) {
                    await delay(2000 * (attempt + 1));
                }
            }
        }
        
        throw new Error(`Failed to fetch after ${retries} attempts`);
    }

    // ==================== DATA EXTRACTION ====================
    function extractPathData(doc, paths, label) {
        log(`Extracting ${label} for paths:`, paths);
        
        const result = {
            paths: {},
            totalQty: 0,
            totalHrs: 0,
            totalInf: 0
        };
        
        const h3Elements = doc.querySelectorAll('h3');
        log(`Found ${h3Elements.length} h3 elements`);
        
        paths.forEach(pathName => {
            let found = false;
            
            h3Elements.forEach(h3 => {
                const text = h3.textContent.trim();
                if (text === `PICKING_PROCESS_PATH: ${pathName}`) {
                    found = true;
                    log(`Found path: ${pathName}`);
                    
                    let nextEl = h3.nextElementSibling;
                    while (nextEl && nextEl.tagName !== 'TABLE') {
                        nextEl = nextEl.nextElementSibling;
                    }
                    
                    if (nextEl && nextEl.tagName === 'TABLE') {
                        const row = nextEl.querySelector('tbody tr');
                        if (row) {
                            const cells = row.querySelectorAll('td');
                            log(`Found ${cells.length} cells for ${pathName}`);
                            
                            if (cells.length >= 6) {
                                const qty = parseInt(cells[2]?.textContent.replace(/,/g, ''), 10) || 0;
                                const inf = parseFloat(cells[4]?.textContent) || 0;
                                const hrs = parseFloat(cells[5]?.textContent) || 0;
                                
                                const goal = CONFIG.GOALS[pathName] || 100;
                                const tph = calcTPH(qty, hrs);
                                
                                result.paths[pathName] = {
                                    quantity: qty,
                                    hours: hrs,
                                    inferred: inf,
                                    tph: tph,
                                    goal: goal,
                                    goalPct: pct(tph, goal)
                                };
                                
                                result.totalQty += qty;
                                result.totalHrs += hrs;
                                result.totalInf += inf;
                                
                                log(`${label} ${pathName}: Qty=${qty}, Hrs=${hrs}, Inf=${inf}, TPH=${tph.toFixed(1)}`);
                            }
                        }
                    }
                }
            });
            
            if (!found) {
                log(`Path NOT found: ${pathName}`);
                result.paths[pathName] = {
                    quantity: 0,
                    hours: 0,
                    inferred: 0,
                    tph: 0,
                    goal: CONFIG.GOALS[pathName] || 100,
                    goalPct: 0
                };
            }
        });
        
        result.tph = calcTPH(result.totalQty, result.totalHrs);
        log(`${label} TOTAL: Qty=${result.totalQty}, Hrs=${result.totalHrs}, TPH=${result.tph.toFixed(1)}`);
        
        return result;
    }

    function extractSupportHours(doc, label) {
        log(`Extracting ${label}...`);
        
        let totalHrs = 0;
        let totalInf = 0;
        
        const tfoot = doc.querySelector('table tfoot tr');
        if (tfoot) {
            const cells = tfoot.querySelectorAll('td, th');
            if (cells.length >= 6) {
                totalHrs = parseFloat(cells[5]?.textContent) || 0;
                totalInf = parseFloat(cells[4]?.textContent) || 0;
                log(`${label} from tfoot: Hrs=${totalHrs}, Inf=${totalInf}`);
            }
        }
        
        if (totalHrs === 0) {
            const rows = doc.querySelectorAll('table tbody tr');
            rows.forEach(row => {
                const cells = row.querySelectorAll('td');
                if (cells.length >= 6 && totalHrs === 0) {
                    const hrs = parseFloat(cells[5]?.textContent) || 0;
                    const inf = parseFloat(cells[4]?.textContent) || 0;
                    if (hrs > 0) {
                        totalHrs = hrs;
                        totalInf = inf;
                        log(`${label} from tbody: Hrs=${totalHrs}, Inf=${totalInf}`);
                    }
                }
            });
        }
        
        return { totalHours: totalHrs, totalInferred: totalInf };
    }

    function extractLeadPA(doc) {
        log('Extracting Lead/PA...');
        
        let totalHrs = 0;
        let totalInf = 0;
        const roles = {};
        
        const rows = doc.querySelectorAll('table tbody tr');
        rows.forEach(row => {
            const cells = row.querySelectorAll('td');
            if (cells.length >= 6) {
                const role = cells[0]?.textContent.trim();
                const inf = parseFloat(cells[4]?.textContent) || 0;
                const hrs = parseFloat(cells[5]?.textContent) || 0;
                
                if (role && hrs > 0) {
                    roles[role] = { hours: hrs, inferred: inf };
                    totalHrs += hrs;
                    totalInf += inf;
                    log(`Lead/PA Role: ${role}, Hrs=${hrs}, Inf=${inf}`);
                }
            }
        });
        
        log(`Lead/PA TOTAL: Hrs=${totalHrs}, Inf=${totalInf}`);
        return { totalHours: totalHrs, totalInferred: totalInf, roles };
    }

    // ==================== CALCULATE DATA ====================
    function calculatePickData(pickDoc, supportDoc) {
        log('=== Calculating PICK Data ===');
        
        const vna = extractPathData(pickDoc, CONFIG.PATHS.VNA, 'Pick-VNA');
        const rebin = extractPathData(pickDoc, CONFIG.PATHS.REBIN, 'Pick-Rebin');
        const single = extractPathData(pickDoc, CONFIG.PATHS.SINGLE, 'Pick-Single');
        const support = supportDoc ? extractSupportHours(supportDoc, 'Pick Support') : { totalHours: 0, totalInferred: 0 };
        
        const totalDirectHrs = vna.totalHrs + rebin.totalHrs + single.totalHrs;
        const totalQty = vna.totalQty + rebin.totalQty + single.totalQty;
        const totalInf = vna.totalInf + rebin.totalInf + single.totalInf;
        
        const vnaPct = totalDirectHrs > 0 ? vna.totalHrs / totalDirectHrs : 0;
        const rebinPct = totalDirectHrs > 0 ? rebin.totalHrs / totalDirectHrs : 0;
        const singlePct = totalDirectHrs > 0 ? single.totalHrs / totalDirectHrs : 0;
        
        const result = {
            vna: {
                quantity: vna.totalQty,
                directHours: vna.totalHrs,
                supportHours: support.totalHours * vnaPct,
                totalHours: vna.totalHrs + (support.totalHours * vnaPct),
                inferred: vna.totalInf + (support.totalInferred * vnaPct),
                tph: calcTPH(vna.totalQty, vna.totalHrs + (support.totalHours * vnaPct)),
                goal: 150,
                paths: vna.paths
            },
            rebin: {
                quantity: rebin.totalQty,
                directHours: rebin.totalHrs,
                supportHours: support.totalHours * rebinPct,
                totalHours: rebin.totalHrs + (support.totalHours * rebinPct),
                inferred: rebin.totalInf + (support.totalInferred * rebinPct),
                tph: calcTPH(rebin.totalQty, rebin.totalHrs + (support.totalHours * rebinPct)),
                goal: 300,
                paths: rebin.paths
            },
            single: {
                quantity: single.totalQty,
                directHours: single.totalHrs,
                supportHours: support.totalHours * singlePct,
                totalHours: single.totalHrs + (support.totalHours * singlePct),
                inferred: single.totalInf + (support.totalInferred * singlePct),
                tph: calcTPH(single.totalQty, single.totalHrs + (support.totalHours * singlePct)),
                goal: 200,
                paths: single.paths
            },
            support: {
                hours: support.totalHours,
                inferred: support.totalInferred
            },
            total: {
                quantity: totalQty,
                directHours: totalDirectHrs,
                supportHours: support.totalHours,
                totalHours: totalDirectHrs + support.totalHours,
                inferred: totalInf + support.totalInferred,
                tph: calcTPH(totalQty, totalDirectHrs + support.totalHours)
            }
        };
        
        log('Pick Data Result:', result);
        return result;
    }

    function calculatePackData(packDoc, shipDoc, supportDoc) {
        log('=== Calculating PACK Data ===');
        
        const packVna = extractPathData(packDoc, CONFIG.PATHS.VNA, 'Pack-VNA');
        const packRebin = extractPathData(packDoc, CONFIG.PATHS.REBIN, 'Pack-Rebin');
        const packSingle = extractPathData(packDoc, CONFIG.PATHS.SINGLE, 'Pack-Single');
        
        const shipVna = extractPathData(shipDoc, CONFIG.PATHS.VNA, 'Ship-VNA');
        const shipRebin = extractPathData(shipDoc, CONFIG.PATHS.REBIN, 'Ship-Rebin');
        const shipSingle = extractPathData(shipDoc, CONFIG.PATHS.SINGLE, 'Ship-Single');
        
        const support = supportDoc ? extractSupportHours(supportDoc, 'Pack Support') : { totalHours: 0, totalInferred: 0 };
        
        const vnaHrs = packVna.totalHrs + shipVna.totalHrs;
        const rebinHrs = packRebin.totalHrs + shipRebin.totalHrs;
        const singleHrs = packSingle.totalHrs + shipSingle.totalHrs;
        const totalDirectHrs = vnaHrs + rebinHrs + singleHrs;
        
        const vnaPct = totalDirectHrs > 0 ? vnaHrs / totalDirectHrs : 0;
        const rebinPct = totalDirectHrs > 0 ? rebinHrs / totalDirectHrs : 0;
        const singlePct = totalDirectHrs > 0 ? singleHrs / totalDirectHrs : 0;
        
        const combinePaths = (packPaths, shipPaths) => {
            const combined = {};
            Object.keys(packPaths).forEach(key => {
                combined[key] = {
                    packQty: packPaths[key].quantity,
                    packHours: packPaths[key].hours,
                    packInferred: packPaths[key].inferred,
                    shipQty: shipPaths[key]?.quantity || 0,
                    shipHours: shipPaths[key]?.hours || 0,
                    shipInferred: shipPaths[key]?.inferred || 0,
                    quantity: shipPaths[key]?.quantity || 0,
                    hours: packPaths[key].hours + (shipPaths[key]?.hours || 0),
                    inferred: packPaths[key].inferred + (shipPaths[key]?.inferred || 0),
                    goal: CONFIG.GOALS[key] || 100
                };
                combined[key].tph = calcTPH(combined[key].quantity, combined[key].hours);
                combined[key].goalPct = pct(combined[key].tph, combined[key].goal);
            });
            return combined;
        };
        
        const result = {
            vna: {
                quantity: shipVna.totalQty,
                packHours: packVna.totalHrs,
                shipHours: shipVna.totalHrs,
                supportHours: support.totalHours * vnaPct,
                totalHours: vnaHrs + (support.totalHours * vnaPct),
                inferred: packVna.totalInf + shipVna.totalInf + (support.totalInferred * vnaPct),
                tph: calcTPH(shipVna.totalQty, vnaHrs + (support.totalHours * vnaPct)),
                goal: 150,
                paths: combinePaths(packVna.paths, shipVna.paths)
            },
            rebin: {
                quantity: shipRebin.totalQty,
                packHours: packRebin.totalHrs,
                shipHours: shipRebin.totalHrs,
                supportHours: support.totalHours * rebinPct,
                totalHours: rebinHrs + (support.totalHours * rebinPct),
                inferred: packRebin.totalInf + shipRebin.totalInf + (support.totalInferred * rebinPct),
                tph: calcTPH(shipRebin.totalQty, rebinHrs + (support.totalHours * rebinPct)),
                goal: 300,
                paths: combinePaths(packRebin.paths, shipRebin.paths)
            },
            single: {
                quantity: shipSingle.totalQty,
                packHours: packSingle.totalHrs,
                shipHours: shipSingle.totalHrs,
                supportHours: support.totalHours * singlePct,
                totalHours: singleHrs + (support.totalHours * singlePct),
                inferred: packSingle.totalInf + shipSingle.totalInf + (support.totalInferred * singlePct),
                tph: calcTPH(shipSingle.totalQty, singleHrs + (support.totalHours * singlePct)),
                goal: 200,
                paths: combinePaths(packSingle.paths, shipSingle.paths)
            },
            support: {
                hours: support.totalHours,
                inferred: support.totalInferred
            },
            total: {
                quantity: shipVna.totalQty + shipRebin.totalQty + shipSingle.totalQty,
                packHours: packVna.totalHrs + packRebin.totalHrs + packSingle.totalHrs,
                shipHours: shipVna.totalHrs + shipRebin.totalHrs + shipSingle.totalHrs,
                supportHours: support.totalHours,
                totalHours: totalDirectHrs + support.totalHours,
                inferred: packVna.totalInf + packRebin.totalInf + packSingle.totalInf +
                          shipVna.totalInf + shipRebin.totalInf + shipSingle.totalInf +
                          support.totalInferred,
                tph: calcTPH(
                    shipVna.totalQty + shipRebin.totalQty + shipSingle.totalQty,
                    totalDirectHrs + support.totalHours
                )
            }
        };
        
        log('Pack Data Result:', result);
        return result;
    }

    // ==================== DISPLAY ====================
    function createDisplay(pick, pack, leadPA) {
        log('=== Creating Display ===');
        
        const existing = document.getElementById('ob-core-pacer');
        if (existing) existing.remove();
        
        const shipQty = pack.total.quantity;
        const totalHrs = pick.total.totalHours + pack.total.totalHours + leadPA.totalHours;
        const totalInf = pick.total.inferred + pack.total.inferred + leadPA.totalInferred;
        const obCoreTPH = calcTPH(shipQty, totalHrs);
        const goalPct = pct(obCoreTPH, CONFIG.OB_CORE_GOAL);
        
        const rebinQty = pack.rebin.quantity;
        const rebinHrs = pick.rebin.totalHours + pack.rebin.totalHours;
        const rebinTPH = calcTPH(rebinQty, rebinHrs);
        const rebinGoalPct = pct(rebinTPH, CONFIG.REBIN_GOAL);
        
        const totalSupport = pick.support.hours + pack.support.hours;
        
        const container = document.createElement('div');
        container.id = 'ob-core-pacer';
        container.style.cssText = 'margin:20px;font-family:Arial,sans-serif;';
        
        let html = `
            <style>
                #ob-core-pacer table { border-collapse:collapse; width:100%; max-width:1400px; background:#fff; box-shadow:0 2px 10px rgba(0,0,0,0.1); }
                #ob-core-pacer th, #ob-core-pacer td { border:1px solid #ddd; padding:8px; }
                #ob-core-pacer .header { background:#34495e; color:#fff; text-align:center; font-weight:bold; }
                #ob-core-pacer .right { text-align:right; }
                #ob-core-pacer .center { text-align:center; }
                #ob-core-pacer .path-row { background:#f8f9fa; font-size:11px; }
                #ob-core-pacer .path-row:hover { background:#eee; }
                #ob-core-pacer .hidden { display:none; }
                #ob-core-pacer .toggle { cursor:pointer; }
                #ob-core-pacer .vna { background:#e8f6f3; }
                #ob-core-pacer .rebin { background:#fef9e7; border-left:4px solid #f39c12; }
                #ob-core-pacer .single { background:#fbeee6; }
                #ob-core-pacer .support { background:#f5eef8; }
                #ob-core-pacer .total-row { background:#d5dbdb; font-weight:bold; }
                #ob-core-pacer .grand-row { background:#e67e22; color:#fff; font-weight:bold; }
                #ob-core-pacer .inf-bad { background:#fadbd8; color:#c0392b; font-weight:bold; }
                #ob-core-pacer .inf-good { background:#d5f5e3; color:#27ae60; }
                #ob-core-pacer .goal-green { background:#27ae60; color:#fff; }
                #ob-core-pacer .goal-yellow { background:#f39c12; color:#fff; }
                #ob-core-pacer .goal-red { background:#e74c3c; color:#fff; }
            </style>
            
            <table>
                <tr>
                    <th colspan="11" style="background:linear-gradient(135deg,#e67e22,#d35400);color:#fff;padding:15px;font-size:16px;">
                        🔶 OB Core Pacer v10.2 | Goal: ${CONFIG.OB_CORE_GOAL} TPH | Rebin: ${CONFIG.REBIN_GOAL} TPH
                    </th>
                </tr>
                
                <tr>
                    <td colspan="11" style="padding:0;">
                        <div style="display:flex;">
                            <div style="flex:1;background:linear-gradient(135deg,#c0392b,#e74c3c);color:#fff;padding:20px;text-align:center;">
                                <div style="font-size:11px;">⏱️ INFERRED</div>
                                <div style="font-size:28px;font-weight:bold;">${fmt(totalInf, 2)}</div>
                                <div style="font-size:10px;">${fmt(pct(totalInf, totalHrs), 1)}% of total</div>
                            </div>
                            <div style="flex:1;background:linear-gradient(135deg,#2c3e50,#34495e);color:#fff;padding:20px;text-align:center;">
                                <div style="font-size:11px;">📊 CURRENT TPH</div>
                                <div style="font-size:28px;font-weight:bold;">${fmt(obCoreTPH, 1)}</div>
                                <div style="font-size:10px;">${fmt(shipQty)} / ${fmt(totalHrs, 2)} hrs</div>
                            </div>
                            <div style="flex:1;background:linear-gradient(135deg,#27ae60,#2ecc71);color:#fff;padding:20px;text-align:center;">
                                <div style="font-size:11px;">🎯 GOAL</div>
                                <div style="font-size:28px;font-weight:bold;">${CONFIG.OB_CORE_GOAL}</div>
                                <div style="font-size:10px;">TPH Target</div>
                            </div>
                            <div style="flex:1;background:${goalColor(goalPct)};color:#fff;padding:20px;text-align:center;">
                                <div style="font-size:11px;">📈 % TO GOAL</div>
                                <div style="font-size:28px;font-weight:bold;">${fmt(goalPct, 1)}%</div>
                                <div style="font-size:10px;">${goalPct >= 100 ? '✓ On Track' : '⚠️ Behind'}</div>
                            </div>
                        </div>
                    </td>
                </tr>
                
                <tr>
                    <td colspan="11" style="padding:0;">
                        <div style="display:flex;background:#8e44ad;color:#fff;">
                            <div style="flex:1;padding:12px;text-align:center;border-right:1px solid rgba(255,255,255,0.2);">
                                <div style="font-size:10px;">🛠️ PICK SUPPORT (100250)</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(pick.support.hours, 2)}</div>
                            </div>
                            <div style="flex:1;padding:12px;text-align:center;border-right:1px solid rgba(255,255,255,0.2);">
                                <div style="font-size:10px;">🛠️ PACK SUPPORT (100245)</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(pack.support.hours, 2)}</div>
                            </div>
                            <div style="flex:1;padding:12px;text-align:center;">
                                <div style="font-size:10px;">📊 TOTAL SUPPORT</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(totalSupport, 2)}</div>
                            </div>
                        </div>
                    </td>
                </tr>
                
                <tr>
                    <td colspan="11" style="padding:0;">
                        <div style="display:flex;background:linear-gradient(135deg,#d68910,#f39c12);color:#fff;">
                            <div style="flex:1;padding:12px;text-align:center;border-right:1px solid rgba(255,255,255,0.2);">
                                <div style="font-size:10px;">⭐ REBIN PICK TPH</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(pick.rebin.tph, 1)}</div>
                            </div>
                            <div style="flex:1;padding:12px;text-align:center;border-right:1px solid rgba(255,255,255,0.2);">
                                <div style="font-size:10px;">⭐ REBIN PACK TPH</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(pack.rebin.tph, 1)}</div>
                            </div>
                            <div style="flex:1;padding:12px;text-align:center;border-right:1px solid rgba(255,255,255,0.2);">
                                <div style="font-size:10px;">⭐ COMBINED</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(rebinTPH, 1)}</div>
                            </div>
                            <div style="flex:1;padding:12px;text-align:center;background:${goalColor(rebinGoalPct)};">
                                <div style="font-size:10px;">% TO GOAL</div>
                                <div style="font-size:20px;font-weight:bold;">${fmt(rebinGoalPct, 1)}%</div>
                            </div>
                        </div>
                    </td>
                </tr>
                
                <tr>
                    <th class="header" style="width:30px;"></th>
                    <th class="header">Category / Path</th>
                    <th class="header">Quantity</th>
                    <th class="header">Direct Hrs</th>
                    <th class="header">Support Hrs</th>
                    <th class="header">Total Hrs</th>
                    <th class="header" style="background:#c0392b;">Inferred</th>
                    <th class="header">TPH</th>
                    <th class="header" style="background:#27ae60;">Goal</th>
                    <th class="header">% Goal</th>
                    <th class="header">% Hrs</th>
                </tr>
                
                <tr>
                    <td colspan="11" style="background:#3498db;color:#fff;padding:10px;font-weight:bold;">
                        📦 PICK (100008 + 100250 Support) - Click ▶ to expand paths
                    </td>
                </tr>
                ${buildPickRows(pick, totalHrs)}
                
                <tr>
                    <td colspan="11" style="background:#9b59b6;color:#fff;padding:10px;font-weight:bold;">
                        📤 PACK (100054 + 100131 + 100245 Support) - Click ▶ to expand paths
                    </td>
                </tr>
                ${buildPackRows(pack, totalHrs)}
                
                <tr>
                    <td colspan="11" style="background:#1abc9c;color:#fff;padding:10px;font-weight:bold;">
                        👥 LEAD/PA (100244)
                    </td>
                </tr>
                <tr>
                    <td></td>
                    <td>OB Lead/PA</td>
                    <td class="right">-</td>
                    <td class="right">${fmt(leadPA.totalHours, 2)}</td>
                    <td class="right">-</td>
                    <td class="right">${fmt(leadPA.totalHours, 2)}</td>
                    <td class="right ${leadPA.totalInferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(leadPA.totalInferred, 2)}</td>
                    <td class="right">-</td>
                    <td class="right">-</td>
                    <td class="center">-</td>
                    <td class="right">${fmt(pct(leadPA.totalHours, totalHrs), 1)}%</td>
                </tr>
                
                <tr class="grand-row">
                    <td colspan="2" style="padding:12px;">🔶 OB CORE TOTAL</td>
                    <td class="right" style="font-size:14px;">${fmt(shipQty)}</td>
                    <td class="right">${fmt(pick.total.directHours + pack.total.packHours + pack.total.shipHours + leadPA.totalHours, 2)}</td>
                    <td class="right">${fmt(totalSupport, 2)}</td>
                    <td class="right">${fmt(totalHrs, 2)}</td>
                    <td class="right" style="background:#c0392b;">${fmt(totalInf, 2)}</td>
                    <td class="right" style="font-size:16px;">${fmt(obCoreTPH, 2)}</td>
                    <td class="right" style="background:#27ae60;">${CONFIG.OB_CORE_GOAL}</td>
                    <td class="center" style="background:${goalColor(goalPct)};font-size:14px;">${fmt(goalPct, 1)}%</td>
                    <td class="right">100%</td>
                </tr>
                
                <tr>
                    <td colspan="11" style="padding:15px;background:#f8f9fa;font-size:11px;">
                        <strong>📐 Formulas:</strong><br>
                        • <strong>Pick TPH</strong> = Pick Qty / (Pick Hrs + Pick Support)<br>
                        • <strong>Pack TPH</strong> = Ship Qty / (Pack Hrs + Ship Hrs + Pack Support)<br>
                        • <strong>OB Core TPH</strong> = Ship Qty / (Pick + Pick Supp + Pack + Ship + Pack Supp + Lead/PA) = ${fmt(shipQty)} / ${fmt(totalHrs, 2)} = <strong style="color:#e67e22;">${fmt(obCoreTPH, 2)} TPH</strong>
                    </td>
                </tr>
            </table>
        `;
        
        container.innerHTML = html;
        
        const target = document.querySelector('table') || document.body;
        if (target.parentNode) {
            target.parentNode.insertBefore(container, target);
        } else {
            document.body.insertBefore(container, document.body.firstChild);
        }
        
        setupToggles();
        log('Display created successfully!');
    }

    function buildPickRows(pick, totalHrs) {
        let html = '';
        
        html += buildCategoryRow('pick-vna', 'VNA Pick', pick.vna, totalHrs, 'vna');
        html += buildPathRows('pick-vna', pick.vna.paths, totalHrs);
        
        html += buildCategoryRow('pick-rebin', '⭐ Rebin Pick', pick.rebin, totalHrs, 'rebin');
        html += buildPathRows('pick-rebin', pick.rebin.paths, totalHrs);
        
        html += buildCategoryRow('pick-single', 'Single/Split Pick', pick.single, totalHrs, 'single');
        html += buildPathRows('pick-single', pick.single.paths, totalHrs);
        
        html += `
            <tr class="support">
                <td>🛠️</td>
                <td>Pick Support (100250)</td>
                <td class="right">-</td>
                <td class="right">-</td>
                <td class="right">${fmt(pick.support.hours, 2)}</td>
                <td class="right">${fmt(pick.support.hours, 2)}</td>
                <td class="right ${pick.support.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(pick.support.inferred, 2)}</td>
                <td class="right">-</td>
                <td class="right">-</td>
                <td class="center">-</td>
                <td class="right">${fmt(pct(pick.support.hours, totalHrs), 1)}%</td>
            </tr>
        `;
        
        html += `
            <tr class="total-row" style="background:#85c1e9;">
                <td colspan="2">📦 Pick Total</td>
                <td class="right">${fmt(pick.total.quantity)}</td>
                <td class="right">${fmt(pick.total.directHours, 2)}</td>
                <td class="right">${fmt(pick.total.supportHours, 2)}</td>
                <td class="right">${fmt(pick.total.totalHours, 2)}</td>
                <td class="right ${pick.total.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(pick.total.inferred, 2)}</td>
                <td class="right">${fmt(pick.total.tph, 2)}</td>
                <td class="right">-</td>
                <td class="center">-</td>
                <td class="right">${fmt(pct(pick.total.totalHours, totalHrs), 1)}%</td>
            </tr>
        `;
        
        return html;
    }

    function buildPackRows(pack, totalHrs) {
        let html = '';
        
        html += buildPackCategoryRow('pack-vna', 'VNA Pack', pack.vna, totalHrs, 'vna');
        html += buildPackPathRows('pack-vna', pack.vna.paths, totalHrs);
        
        html += buildPackCategoryRow('pack-rebin', '⭐ Rebin Pack', pack.rebin, totalHrs, 'rebin');
        html += buildPackPathRows('pack-rebin', pack.rebin.paths, totalHrs);
        
        html += buildPackCategoryRow('pack-single', 'Single/Split Pack', pack.single, totalHrs, 'single');
        html += buildPackPathRows('pack-single', pack.single.paths, totalHrs);
        
        html += `
            <tr class="support">
                <td>🛠️</td>
                <td>Pack Support (100245)</td>
                <td class="right">-</td>
                <td class="right">-</td>
                <td class="right">${fmt(pack.support.hours, 2)}</td>
                <td class="right">${fmt(pack.support.hours, 2)}</td>
                <td class="right ${pack.support.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(pack.support.inferred, 2)}</td>
                <td class="right">-</td>
                <td class="right">-</td>
                <td class="center">-</td>
                <td class="right">${fmt(pct(pack.support.hours, totalHrs), 1)}%</td>
            </tr>
        `;
        
        html += `
            <tr class="total-row" style="background:#d2b4de;">
                <td colspan="2">📤 Pack Total</td>
                <td class="right">${fmt(pack.total.quantity)}</td>
                <td class="right">${fmt(pack.total.packHours + pack.total.shipHours, 2)}</td>
                <td class="right">${fmt(pack.total.supportHours, 2)}</td>
                <td class="right">${fmt(pack.total.totalHours, 2)}</td>
                <td class="right ${pack.total.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(pack.total.inferred, 2)}</td>
                <td class="right">${fmt(pack.total.tph, 2)}</td>
                <td class="right">-</td>
                <td class="center">-</td>
                <td class="right">${fmt(pct(pack.total.totalHours, totalHrs), 1)}%</td>
            </tr>
        `;
        
        return html;
    }

    function buildCategoryRow(id, name, data, totalHrs, cssClass) {
        const gp = pct(data.tph, data.goal);
        const gc = gp >= 100 ? 'goal-green' : gp >= 80 ? 'goal-yellow' : 'goal-red';
        
        return `
            <tr class="${cssClass}" data-toggle="${id}">
                <td class="toggle" onclick="window.obToggle('${id}')"><span id="${id}-icon">▶</span></td>
                <td class="toggle" onclick="window.obToggle('${id}')"><strong>${name}</strong></td>
                <td class="right">${fmt(data.quantity)}</td>
                <td class="right">${fmt(data.directHours, 2)}</td>
                <td class="right">${fmt(data.supportHours, 2)}</td>
                <td class="right">${fmt(data.totalHours, 2)}</td>
                <td class="right ${data.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(data.inferred, 2)}</td>
                <td class="right"><strong>${fmt(data.tph, 2)}</strong></td>
                <td class="right" style="background:#d5f5e3;">${data.goal}</td>
                <td class="center ${gc}">${fmt(gp, 1)}%</td>
                <td class="right">${fmt(pct(data.totalHours, totalHrs), 1)}%</td>
            </tr>
        `;
    }

    function buildPackCategoryRow(id, name, data, totalHrs, cssClass) {
        const gp = pct(data.tph, data.goal);
        const gc = gp >= 100 ? 'goal-green' : gp >= 80 ? 'goal-yellow' : 'goal-red';
        
        return `
            <tr class="${cssClass}" data-toggle="${id}">
                <td class="toggle" onclick="window.obToggle('${id}')"><span id="${id}-icon">▶</span></td>
                <td class="toggle" onclick="window.obToggle('${id}')">
                    <strong>${name}</strong>
                    <span style="font-size:9px;color:#666;">(P:${fmt(data.packHours,1)} S:${fmt(data.shipHours,1)})</span>
                </td>
                <td class="right">${fmt(data.quantity)}</td>
                <td class="right">${fmt(data.packHours + data.shipHours, 2)}</td>
                <td class="right">${fmt(data.supportHours, 2)}</td>
                <td class="right">${fmt(data.totalHours, 2)}</td>
                <td class="right ${data.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(data.inferred, 2)}</td>
                <td class="right"><strong>${fmt(data.tph, 2)}</strong></td>
                <td class="right" style="background:#d5f5e3;">${data.goal}</td>
                <td class="center ${gc}">${fmt(gp, 1)}%</td>
                <td class="right">${fmt(pct(data.totalHours, totalHrs), 1)}%</td>
            </tr>
        `;
    }

    function buildPathRows(parentId, paths, totalHrs) {
        let html = '';
        
        Object.keys(paths).forEach(key => {
            const p = paths[key];
            if (p.quantity > 0 || p.hours > 0) {
                const gp = p.goalPct || pct(p.tph, p.goal);
                const gc = gp >= 100 ? 'goal-green' : gp >= 80 ? 'goal-yellow' : 'goal-red';
                const name = CONFIG.PATH_NAMES[key] || key;
                
                html += `
                    <tr class="path-row hidden" data-parent="${parentId}">
                        <td style="padding-left:20px;">↳</td>
                        <td style="padding-left:20px;">
                            ${name}<br>
                            <code style="font-size:9px;color:#999;">${key}</code>
                        </td>
                        <td class="right">${fmt(p.quantity)}</td>
                        <td class="right">${fmt(p.hours, 2)}</td>
                        <td class="right">-</td>
                        <td class="right">${fmt(p.hours, 2)}</td>
                        <td class="right ${p.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(p.inferred, 2)}</td>
                        <td class="right">${fmt(p.tph, 2)}</td>
                        <td class="right" style="background:#d5f5e3;">${p.goal}</td>
                        <td class="center ${gc}">${fmt(gp, 1)}%</td>
                        <td class="right">${fmt(pct(p.hours, totalHrs), 1)}%</td>
                    </tr>
                `;
            }
        });
        
        return html;
    }

    function buildPackPathRows(parentId, paths, totalHrs) {
        let html = '';
        
        Object.keys(paths).forEach(key => {
            const p = paths[key];
            if (p.quantity > 0 || p.hours > 0) {
                const gp = p.goalPct || pct(p.tph, p.goal);
                const gc = gp >= 100 ? 'goal-green' : gp >= 80 ? 'goal-yellow' : 'goal-red';
                const name = CONFIG.PATH_NAMES[key] || key;
                
                html += `
                    <tr class="path-row hidden" data-parent="${parentId}">
                        <td style="padding-left:20px;">↳</td>
                        <td style="padding-left:20px;">
                            ${name}<br>
                            <code style="font-size:9px;color:#999;">${key}</code>
                            <span style="font-size:9px;color:#999;">(P:${fmt(p.packHours,1)} S:${fmt(p.shipHours,1)})</span>
                        </td>
                        <td class="right">${fmt(p.quantity)}</td>
                        <td class="right">${fmt(p.hours, 2)}</td>
                        <td class="right">-</td>
                        <td class="right">${fmt(p.hours, 2)}</td>
                        <td class="right ${p.inferred > 0 ? 'inf-bad' : 'inf-good'}">${fmt(p.inferred, 2)}</td>
                        <td class="right">${fmt(p.tph, 2)}</td>
                        <td class="right" style="background:#d5f5e3;">${p.goal}</td>
                        <td class="center ${gc}">${fmt(gp, 1)}%</td>
                        <td class="right">${fmt(pct(p.hours, totalHrs), 1)}%</td>
                    </tr>
                `;
            }
        });
        
        return html;
    }

    function setupToggles() {
        window.obToggle = function(id) {
            const rows = document.querySelectorAll(`[data-parent="${id}"]`);
            const icon = document.getElementById(`${id}-icon`);
            
            if (rows.length > 0) {
                const isHidden = rows[0].classList.contains('hidden');
                rows.forEach(row => {
                    row.classList.toggle('hidden');
                });
                if (icon) {
                    icon.textContent = isHidden ? '▼' : '▶';
                }
            }
        };
    }

    // ==================== MAIN ====================
    async function main() {
        log('========================================');
        log('Starting OB Core Pacer v10.2');
        log('========================================');
        
        try {
            const url = new URL(window.location.href);
            const warehouseId = url.searchParams.get('warehouseId');
            
            if (!warehouseId) {
                throw new Error('No warehouse ID in URL');
            }
            
            const spanTypeInput = document.querySelector('input[name="spanType"]:checked');
            if (!spanTypeInput) {
                throw new Error('Please select Day, Week, or Intraday first');
            }
            
            const spanType = spanTypeInput.value;
            const dateValue = getDateValue(spanType);
            
            if (!dateValue) {
                throw new Error('No date selected');
            }
            
            const baseUrl = buildBaseUrl(spanType, dateValue);
            
            // Loading indicator
            const loading = document.createElement('div');
            loading.id = 'ob-loading';
            loading.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:linear-gradient(135deg,#e67e22,#d35400);color:#fff;padding:30px 50px;border-radius:12px;z-index:99999;font-family:Arial;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,0.3);';
            loading.innerHTML = '<div style="font-size:20px;margin-bottom:15px;">🔶 OB Core Pacer v10.2</div><div>Loading 6 data sources...</div><div style="font-size:10px;margin-top:10px;">Pick | Pack | Ship | Supports | Lead/PA</div>';
            document.body.appendChild(loading);
            
            // Fetch all pages
            const [pickDoc, pickSupportDoc, packDoc, shipDoc, packSupportDoc, leadDoc] = await Promise.all([
                fetchPage(buildProcessUrl(baseUrl, CONFIG.PROCESS.PICK, true)).catch(e => { log('Pick failed', e); return null; }),
                fetchPage(buildProcessUrl(baseUrl, CONFIG.PROCESS.PICK_SUPPORT, false)).catch(e => { log('Pick Support failed', e); return null; }),
                fetchPage(buildProcessUrl(baseUrl, CONFIG.PROCESS.PACK, true)).catch(e => { log('Pack failed', e); return null; }),
                fetchPage(buildProcessUrl(baseUrl, CONFIG.PROCESS.SHIP, true)).catch(e => { log('Ship failed', e); return null; }),
                fetchPage(buildProcessUrl(baseUrl, CONFIG.PROCESS.PACK_SUPPORT, false)).catch(e => { log('Pack Support failed', e); return null; }),
                fetchPage(buildLeadUrl(baseUrl, CONFIG.PROCESS.LEAD_PA)).catch(e => { log('Lead/PA failed', e); return null; })
            ]);
            
            loading.remove();
            
            if (!pickDoc) throw new Error('Failed to fetch Pick (100008)');
            if (!packDoc) throw new Error('Failed to fetch Pack (100054)');
            if (!shipDoc) throw new Error('Failed to fetch Ship (100131)');
            
            const pickData = calculatePickData(pickDoc, pickSupportDoc);
            const packData = calculatePackData(packDoc, shipDoc, packSupportDoc);
            const leadPAData = leadDoc ? extractLeadPA(leadDoc) : { totalHours: 0, totalInferred: 0, roles: {} };
            
            createDisplay(pickData, packData, leadPAData);
            
            log('========================================');
            log('Complete!');
            log('========================================');
            
        } catch (error) {
            logError('Main error', error);
            document.getElementById('ob-loading')?.remove();
            
            const errorDiv = document.createElement('div');
            errorDiv.style.cssText = 'position:fixed;top:20px;right:20px;background:#e74c3c;color:#fff;padding:20px;border-radius:8px;z-index:99999;font-family:Arial;max-width:400px;';
            errorDiv.innerHTML = `<strong>❌ Error</strong><br><br>${error.message}<br><br><small>Press F12 for details</small>`;
            document.body.appendChild(errorDiv);
            setTimeout(() => errorDiv.remove(), 15000);
        }
    }

    // Start
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(main, 3000));
    } else {
        setTimeout(main, 3000);
    }

})();
