let csrf = '', me = null, page = 'dashboard', editorContext = null, selectedPlayer = null;
        const $ = s => document.querySelector(s); const jsAttr = s => JSON.stringify(String(s ?? '')).replace(/"/g, '&quot;'); const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        async function api(url, opts = {}) { opts.credentials = 'same-origin'; opts.headers = { ...(opts.headers || {}), 'X-CSRF-Token': csrf }; if (opts.body && typeof opts.body !== 'string') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.body) } let r = await fetch(url, opts); let d = {}; try { d = await r.json() } catch { } if (!r.ok) throw Error(d.error || d.message || ('Request failed: ' + r.status)); if (d.staged) { window._panelStageToast = true; refreshChangeDock().catch(() => { }) } return d }
        function toast(m, bad = false) { if (window._panelStageToast && !bad) { m = 'Saved to pending changes. The bot will not use it until you click Release changes.'; window._panelStageToast = false } let t = $('#toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.style.display = 'block'; clearTimeout(window._toastTimer); window._toastTimer = setTimeout(() => t.style.display = 'none', 4500) }
        async function refreshChangeDock() { const d = await api('/api/changes'); const dock = $('#changeDock'); if (!dock) return; $('#pendingCount').textContent = String(d.count || 0); $('#pendingList').innerHTML = (d.items || []).slice(-4).reverse().map(x => `<span>${esc(x.label || x.method || 'Change')} · ${esc(x.actor_id || 'admin')}</span>`).join(''); if (d.expires_at) { const expiry = new Date(d.expires_at * 1000); $('#pendingExpiry').textContent = 'Automatically expires ' + expiry.toLocaleString() + ' (6 hours after the latest edit). Draft survives refreshes and closed tabs.' } const actions = dock.querySelector('.change-dock-actions'); if (actions) actions.style.display = me?.role === 'admin' ? 'flex' : 'none'; if (me?.role !== 'admin') $('#pendingExpiry').textContent += ' A full administrator must release or discard these changes.'; dock.style.display = d.count ? 'flex' : 'none' }
        async function releasePendingChanges() { if (!confirm('Release all pending changes to the live bot now?')) return; try { const d = await api('/api/changes/release', { method: 'POST', body: {} }); await refreshChangeDock(); toast(`Released ${d.released || 0} change(s). They are now live.`); loadPage() } catch (e) { await refreshChangeDock(); toast(e.message, true) } }
        async function discardPendingChanges() { if (!confirm('Discard every pending change? The live bot will remain unchanged.')) return; try { const d = await api('/api/changes/discard', { method: 'POST', body: {} }); await refreshChangeDock(); toast(`Discarded ${d.discarded || 0} pending change(s).`) } catch (e) { toast(e.message, true) } }
        function setPage(p) { toggleMobileNav(false); if ((p === 'redeemCodes' || p === 'seasonPass') && me?.role !== 'admin') return toast('Full administrator access is required.', true); page = p; document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.page === p)); $('#crumb').textContent = ({ dashboard: 'Dashboard', dexes: 'TSDEX Manager', templates: 'Card Templates', packs: 'Pack Manager', sbcs: 'SBC Manager', redeemCodes: 'Redeem Codes', specialEvents: 'Special Events', players: 'Players & Inventory', leagues: 'League Manager', seasonPass: 'Season Pass', userlogs: 'User Logs', audit: 'Admin Logs', settings: 'Bot Settings', access: 'Admin Access' })[p]; $('#pageTitle').textContent = $('#crumb').textContent; $('#pageSubtitle').textContent = ({ dashboard: 'Live bot data and management tools.', dexes: 'Create, edit, and retire cards in the master catalogue.', templates: 'Upload and map card template images.', packs: 'Manage shop visibility, pricing, odds, and pack rules.', sbcs: 'Configure SBC requirements, limits, and stacked reward filters.', redeemCodes: 'Create and remove redeem codes and review claim counts.', specialEvents: 'Create and manage special event names, emojis and spawn chances.', players: 'Search player records and manage their inventories.', leagues: 'Live Elo leaderboard, league tiers, ranked records and administrative rating controls.', seasonPass: 'Configure Silver and Gold rewards, level XP and global pass resets.', userlogs: 'Review messages, commands, buttons, catches, reactions and other player activity.', audit: 'Review administrator actions.', settings: 'Manage global gameplay lists and server controls.', access: 'Add or remove dashboard administrators and moderators without editing Python.' })[p]; loadPage() }
        function toggleMobileNav(force) {
            const side = document.querySelector('.side');
            const toggle = $('#menuToggle');
            if (!side || !toggle) return;
            const open = typeof force === 'boolean' ? force : !side.classList.contains('nav-open');
            side.classList.toggle('nav-open', open);
            toggle.setAttribute('aria-expanded', String(open));
            toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
            toggle.querySelector('.menu-icon').textContent = open ? '✕' : '☰';
        }
        $('#menuToggle')?.addEventListener('click', () => toggleMobileNav());
        document.addEventListener('keydown', event => { if (event.key === 'Escape') toggleMobileNav(false); });
        document.addEventListener('click', event => {
            if (window.innerWidth <= 720 && !event.target.closest('.side')) toggleMobileNav(false);
        });
        document.querySelectorAll('.nav button').forEach(b => b.onclick = () => { toggleMobileNav(false); setPage(b.dataset.page); });
        // Only close the editor when a pointer press starts and ends on the backdrop.
        // A text-selection drag that starts inside the modal must never count as an outside click.
        const modalBackdrop = $('#modalback');
        let modalPointerStartedOnBackdrop = false;
        modalBackdrop?.addEventListener('pointerdown', event => {
            modalPointerStartedOnBackdrop = event.target === modalBackdrop;
        });
        modalBackdrop?.addEventListener('click', event => {
            const shouldClose = event.target === modalBackdrop && modalPointerStartedOnBackdrop;
            modalPointerStartedOnBackdrop = false;
            if (shouldClose) closeModal();
        });
        let formKind = '';
        function field(name, label, value, type = 'text', extra = {}) { let id = 'f_' + name.replace(/[^a-z0-9]/gi, '_'); let attrs = Object.entries(extra).filter(([k]) => !['options', 'full', 'help', 'searchPlaceholder'].includes(k)).map(([k, v]) => `${k}="${esc(v)}"`).join(' '); let content = type === 'textarea' ? `<textarea id="${id}" ${attrs}>${esc(value ?? '')}</textarea>` : type === 'searchselect' ? `<input id="${id}_search" type="search" placeholder="${esc(extra.searchPlaceholder || 'Type to search options…')}" oninput="filterSelectOptions('${id}',this.value)"><select id="${id}" ${attrs}>${(extra.options || []).map(o => `<option value="${esc(o.value)}" ${String(value ?? '') === String(o.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>` : type === 'select' ? `<select id="${id}" ${attrs}>${(extra.options || []).map(o => `<option value="${esc(o.value)}" ${String(value) === String(o.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>` : `<input id="${id}" type="${type}" value="${esc(value ?? '')}" ${attrs}>`; return `<div class="formfield ${extra.full ? 'full' : ''}"><label for="${id}">${esc(label)}</label>${content}${extra.help ? `<div class="formhelp">${esc(extra.help)}</div>` : ''}</div>` }
        function filterSelectOptions(id, query) { const select = $('#' + id); if (!select) return; const q = String(query || '').trim().toLowerCase(); for (const option of select.options) { option.hidden = !!q && !option.textContent.toLowerCase().includes(q) } if (select.selectedOptions[0]?.hidden) select.value = '' }
        function checkField(name, label, value, help = '') { let id = 'f_' + name; return `<label class="formcheck"><input id="${id}" type="checkbox" ${value ? 'checked' : ''}><span><b>${esc(label)}</b>${help ? `<span class="formhelp"> · ${esc(help)}</span>` : ''}</span></label>` }
        function templateFilterField(idSuffix, label, selected, help = '') {
            const id = 'f_' + idSuffix;
            const selectedPaths = new Set((Array.isArray(selected) ? selected : (selected ? [selected] : [])).map(value => String(value)));
            const templates = (window._templateItems || []).map(item => ({ path: String(item.path || ''), label: String(item.key || item.path || '').replace(/_/g, ' ') })).filter(item => item.path);
            // Preserve any currently configured path even if its registry entry was removed later.
            for (const path of selectedPaths) {
                if (path && !templates.some(item => item.path === path)) templates.push({ path, label: path.split('/').pop() + ' (current)' });
            }
            const options = templates.map(item => {
                const search = `${item.label} ${item.path}`.toLowerCase();
                return `<label class="template-filter-option" data-search="${esc(search)}"><input type="checkbox" value="${esc(item.path)}" ${selectedPaths.has(item.path) ? 'checked' : ''}><span>${esc(item.label)}</span></label>`;
            }).join('');
            return `<div class="formfield full template-filter-field"><label>${esc(label)}</label><input id="${id}_search" type="search" placeholder="Search registered templates…" oninput="filterTemplateFilter('${id}',this.value)"><div class="template-filter-list" id="${id}_options">${options || '<div class="formhelp">No registered templates found.</div>'}</div>${help ? `<div class="formhelp">${esc(help)}</div>` : ''}</div>`;
        }
        function filterTemplateFilter(id, query) {
            const q = String(query || '').trim().toLowerCase();
            document.querySelectorAll(`#${id}_options .template-filter-option`).forEach(option => {
                option.style.display = !q || (option.dataset.search || '').includes(q) ? '' : 'none';
            });
        }
        function openEditor(title, obj, ctx) {
            editorContext = { ...ctx, base: obj }; formKind = ctx.url.includes('/special-events') ? 'special' : ctx.url.includes('/dexes') ? 'dex' : ctx.url.includes('/packs') ? 'pack' : 'sbc';
            $('#modalTitle').textContent = title; $('#modalHint').textContent = formKind === 'dex' ? 'Card details, artwork and gameplay attributes.' : formKind === 'pack' ? 'Shop settings, rarity range and pack odds.' : formKind === 'special' ? 'Configure the event label, emoji and global spawn chance.' : 'SBC details, requirements and reward.';
            const v = obj || {}; let f = '';
            if (formKind === 'dex') {
                f += field('name', 'TSDEX name', v.name || '', 'text', { required: true });
                f += field('rarity_score', 'Rarity score', v.rarity_score ?? 1, 'number', { required: true, step: '0.001', min: '0.001', max: '25' });
                f += field('type', 'Card type', v.type || 'player', 'select', { options: [{ value: 'player', label: 'Player' }, { value: 'team', label: 'Team' }, { value: 'club', label: 'Club' }, { value: 'manager', label: 'Manager' }] });
                f += field('image_url', 'Player / team image URL', v.image_url || '', 'url', { full: true, help: 'Direct image link. You can leave this blank and add the image later.' });
                f += field('club_logo_url', 'Club logo URL', v.club_logo_url || '', 'url', { full: true });
                f += field('codename', 'Codename', v.codename || '');
                f += field('catch_codename', 'Catch codename', v.catch_codename || '');
                f += field('position', 'Positions (comma separated)', Array.isArray(v.position) ? v.position.join(', ') : (v.position || ''), 'text', { help: 'Examples: atk, mf, def, gk' });
                const templateOptions = [{ value: '', label: 'Default template' }, ...(window._templateItems || []).map(x => ({ value: x.path, label: x.key.replace(/_/g, ' ') }))]; if (v.template && !templateOptions.some(x => x.value === v.template)) templateOptions.push({ value: v.template, label: 'Current template' });
                f += field('template', 'Card template', v.template || '', 'searchselect', { options: templateOptions, searchPlaceholder: 'Search card templates…', help: 'Choose a registered template. Type above the dropdown to filter.' });
                f += field('description', 'Description', v.description || '', 'textarea', { full: true });
            } else if (formKind === 'pack') {
                f += field('name', 'Pack name', v.name || '', 'text', { required: true });
                f += field('price', 'Price (Scout Credits)', v.price ?? 0, 'number', { min: '0', step: '1' });
                f += field('rarity_min', 'Minimum rarity score', v.rarity_min ?? 1, 'number', { min: '0', step: '0.001' });
                f += field('rarity_max', 'Maximum rarity score', v.rarity_max ?? 10, 'number', { min: '0', step: '0.001' });
                f += field('limit', 'Purchase / stock limit', v.limit ?? 100, 'number', { min: '0', step: '1', help: 'Use a large number for effectively unlimited stock.' });
                f += field('obtainable_only', 'Card pool', v.obtainable_only || 'only_obtainable', 'select', { options: [{ value: 'only_obtainable', label: 'Obtainable only' }, { value: 'only_unobtainable', label: 'Unobtainable only' }, { value: 'both', label: 'Both' }] });
                f += templateFilterField('pack_templates', 'Allowed card templates', v.template, 'Optional. Select one or more templates. The pack will only draw cards whose registered base template matches one of these selections. Leave all unchecked to allow every template.');
                const eventOptions = [{ value: '', label: 'None — use random special chance' }, ...(window._specialEvents || []).map(x => ({ value: x.name, label: `${x.emoji} ${x.name}` }))];
                f += field('forced_special_event', 'Guaranteed special event', v.forced_special_event || '', 'searchselect', { options: eventOptions, searchPlaceholder: 'Search special events…', help: 'Optional. Leave blank for random special chance.' });
                f += field('special_odds', 'Special chance (%)', Number(v.special_odds ?? 0.01) * 100, 'number', { min: '0', max: '100', step: '0.1' });
                const odds = v.evolutions_odds || { 0: .95, 1: .03, 2: .015, 3: .005 };
                f += field('evo0', 'Base evolution chance (%)', Number(odds[0] ?? odds['0'] ?? 0) * 100, 'number', { min: '0', max: '100', step: '0.1' });
                f += field('evo1', 'Level 1 chance (%)', Number(odds[1] ?? odds['1'] ?? 0) * 100, 'number', { min: '0', max: '100', step: '0.1' });
                f += field('evo2', 'Level 2 chance (%)', Number(odds[2] ?? odds['2'] ?? 0) * 100, 'number', { min: '0', max: '100', step: '0.1' });
                f += field('evo3', 'Level 3 chance (%)', Number(odds[3] ?? odds['3'] ?? 0) * 100, 'number', { min: '0', max: '100', step: '0.1' });
                f += field('description', 'Description', v.description || '', 'textarea', { full: true });
                f += checkField('shop_enabled', 'Visible in the shop', v.shop_enabled !== false, 'When hidden, existing owners can still open this pack.');
            } else if (formKind === 'special') {
                f += field('name', 'Event name', v.name || '', 'text', { required: true, maxlength: 40 });
                f += field('emoji', 'Event emoji', v.emoji || '✨', 'text', { required: true, maxlength: 100, help: 'Unicode emoji or a custom Discord emoji.' });
                f += field('spawn_chance', 'Global spawn chance (%)', Number(v.spawn_chance ?? 0) * 100, 'number', { min: '0', max: '100', step: '0.01', help: 'All event chances combined must not exceed 100%.' });
            } else {
                const reward = v.reward || { type: 'pack', name: 'Reward', amount: 1 };
                const rewardDexOptions = (window._dexes || []).map(x => ({ value: x.name, label: x.name }));
                if (reward.type === 'specific_dex' && reward.name && !rewardDexOptions.some(x => x.value === reward.name)) rewardDexOptions.push({ value: reward.name, label: reward.name + ' (current)' });
                const rewardPackOptions = (window._packs || []).map(x => ({ value: x.name, label: x.name }));
                if (reward.type === 'specific_pack' && reward.name && !rewardPackOptions.some(x => x.value === reward.name)) rewardPackOptions.push({ value: reward.name, label: reward.name + ' (current)' });
                const rewardEventOptions = [{ value: '', label: 'No special event' }, ...(window._specialEvents || []).map(x => ({ value: x.name, label: `${x.emoji} ${x.name}` }))];
                f += field('id', 'SBC ID', v.id || '', 'text', { required: true, help: 'Used by the bot internally. Avoid changing it after launch.' });
                f += field('name', 'Display name', v.name || v.id || '', 'text', { required: true });
                f += field('limit_per_player', 'Completions per player', v.limit_per_player ?? 1, 'number', { min: '0', step: '1' });
                f += field('obtainable_only', 'Allow unobtainable cards?', String(v.obtainable_only ?? 'true'), 'select', { options: [{ value: 'true', label: 'Obtainable cards only' }, { value: 'false', label: 'Allow all cards' }] });
                f += field('description', 'Description', v.description || '', 'textarea', { full: true });
                f += '<div class="formfield full"><label>Required cards</label><div class="formhelp">Add one row per requirement. Supported types: maximum/minimum rarity, exact TSDEX, keyword, and template.</div><div id="requirementsList" class="reqlist"></div><button type="button" onclick="addRequirement()">+ Add requirement</button></div>';
                f += '<div class="formfield full"><label>Reward</label><div class="formhelp">For random TSDEX rewards, all selected filters stack together: position AND template AND rarity odds. Special event and evolution level are applied to each awarded card. Special-event cards are always base evolution.</div><div class="fieldgrid">' +
                    field('reward_type', 'Reward type', reward.type || 'pack', 'select', { options: [{ value: 'pack', label: 'Random TSDEX reward' }, { value: 'specific_dex', label: 'Specific TSDEX' }, { value: 'specific_pack', label: 'Configured pack (add to inventory)' }], onchange: 'syncSbcRewardFields()' }) +
                    field('reward_name', 'Random reward label (optional)', reward.type === 'pack' ? (reward.name || '') : '', 'text', { help: 'Display label only; actual cards are selected using the filters below.' }) +
                    field('reward_dex_name', 'TSDEX to award', reward.type === 'specific_dex' ? reward.name : (rewardDexOptions[0]?.value || ''), 'searchselect', { options: rewardDexOptions, searchPlaceholder: 'Search TSDEX catalogue…' }) +
                    field('reward_pack_name', 'Configured pack to award', reward.type === 'specific_pack' ? reward.name : (rewardPackOptions[0]?.value || ''), 'searchselect', { options: rewardPackOptions, searchPlaceholder: 'Search configured packs…' }) +
                    field('reward_amount', 'Reward quantity', reward.amount ?? 1, 'number', { min: '1', max: '100', step: '1' }) +
                    field('reward_position', 'Position filter(s)', Array.isArray(reward.position) ? reward.position.join(', ') : (reward.position || ''), 'text', { help: 'Optional. Multiple values are comma-separated: GK, DEF, MF, ATK.' }) +
                    field('reward_template', 'Template filter(s)', Array.isArray(reward.template) ? reward.template.join(', ') : (reward.template || ''), 'text', { help: 'Optional. Supports multiple comma-separated template keys or paths.' }) +
                    field('reward_odds', 'Rarity odds', Object.entries(reward.odds || {}).map(([k, val]) => `${k}: ${Number(val) * 100}`).join('\n'), 'textarea', { full: true, help: 'One rarity and chance per line, e.g. 0.08:70. Multiple rarity values are supported; chances are relative weights.' }) +
                    field('reward_special_event', 'Special event on awarded cards', reward.special_event || '', 'searchselect', { options: rewardEventOptions, searchPlaceholder: 'Search special events…', help: 'Optional. Applies to random and specific TSDEX rewards.' }) +
                    field('reward_evo_lvl', 'Evolution level on awarded cards', reward.evo_lvl ?? 0, 'select', { options: [{ value: 0, label: 'Base (0)' }, { value: 1, label: 'Level 1' }, { value: 2, label: 'Level 2' }, { value: 3, label: 'Level 3' }], help: 'Special-event cards cannot evolve; selecting an event forces Base.' }) +
                    '</div></div>';
                window._editingRequirements = JSON.parse(JSON.stringify(v.requirements || []));
            }
            $('#formFields').innerHTML = f;
            if (formKind === 'sbc') { renderRequirements(); syncSbcRewardFields(); }
            $('#modalback').style.display = 'flex';
        }
        function syncSbcRewardFields() {
            const type = $('#f_reward_type')?.value || 'pack';
            const setVisible = (name, visible) => { const el = $('#f_' + name)?.closest('.formfield'); if (el) el.style.display = visible ? '' : 'none' };
            setVisible('reward_name', type === 'pack');
            setVisible('reward_dex_name', type === 'specific_dex');
            setVisible('reward_pack_name', type === 'specific_pack');
            setVisible('reward_position', type === 'pack');
            setVisible('reward_template', type === 'pack');
            setVisible('reward_odds', type === 'pack');
            setVisible('reward_special_event', type !== 'specific_pack');
            setVisible('reward_evo_lvl', type !== 'specific_pack');
        }
        function addRequirement() { window._editingRequirements = window._editingRequirements || []; window._editingRequirements.push({ type: 'max_rarity_score', score: 0.1, quantity: 1, label: '1x DEX' }); renderRequirements() }
        function renderRequirements() {
            const host = $('#requirementsList');
            if (!host) return;
            host.innerHTML = (window._editingRequirements || []).map((r, i) => `
  <div class="reqitem" data-index="${i}">
   <div class="wide"><div class="actionbar"><b>Requirement ${i + 1}</b><button type="button" class="danger" onclick="removeRequirement(${i})">Remove</button></div></div>
   <div class="formfield"><label>Requirement type</label><select data-key="type">
    <option value="max_rarity_score" ${r.type === 'max_rarity_score' ? 'selected' : ''}>Maximum rarity score</option>
    <option value="min_rarity_score" ${r.type === 'min_rarity_score' ? 'selected' : ''}>Minimum rarity score</option>
    <option value="specific_dex" ${r.type === 'specific_dex' ? 'selected' : ''}>Specific TSDEX</option>
    <option value="specific_keyword" ${r.type === 'specific_keyword' ? 'selected' : ''}>Name keyword</option>
    <option value="specific_template" ${r.type === 'specific_template' ? 'selected' : ''}>Specific template</option>
   </select></div>
   <div class="formfield"><label>Quantity</label><input data-key="quantity" type="number" min="1" step="1" value="${esc(r.quantity ?? 1)}"></div>
   <div class="formfield"><label>Rarity score / TSDEX name / template</label><input data-key="value" value="${esc(r.score ?? r.name ?? r.template ?? '')}"></div>
   <div class="formfield"><label>Requirement label</label><input data-key="label" value="${esc(r.label || '')}"></div>
   <div class="formfield"><label>Minimum evolution level</label><select data-key="min_evo_lvl"><option value="">Any</option>${[0, 1, 2, 3].map(n => `<option value="${n}" ${String(r.min_evo_lvl ?? '') === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
   <div class="formfield"><label>Maximum evolution level</label><select data-key="max_evo_lvl"><option value="">Any</option>${[0, 1, 2, 3].map(n => `<option value="${n}" ${String(r.max_evo_lvl ?? '') === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div>`).join('') || '<div class="empty">No requirements added yet.</div>';
            host.querySelectorAll('.reqitem').forEach(el => {
                el.querySelectorAll('input,select').forEach(inp => {
                    inp.addEventListener('change', () => {
                        const i = Number(el.dataset.index), key = inp.dataset.key, r = window._editingRequirements[i];
                        if (key === 'type') {
                            r.type = inp.value;
                            const val = el.querySelector('[data-key="value"]').value;
                            delete r.score; delete r.name; delete r.template;
                            if (r.type === 'specific_dex') r.name = val;
                            else if (['specific_keyword', 'specific_template'].includes(r.type)) r.template = val;
                            else r.score = Number(val);
                        } else if (key === 'quantity') r.quantity = Number(inp.value);
                        else if (key === 'label') r.label = inp.value;
                        else if (key === 'min_evo_lvl' || key === 'max_evo_lvl') {
                            if (inp.value === '') delete r[key]; else r[key] = Number(inp.value);
                        } else {
                            delete r.score; delete r.name; delete r.template;
                            if (r.type === 'specific_dex') r.name = inp.value;
                            else if (['specific_keyword', 'specific_template'].includes(r.type)) r.template = inp.value;
                            else r.score = Number(inp.value);
                        }
                    });
                });
            });
        }
        function removeRequirement(i) { window._editingRequirements.splice(i, 1); renderRequirements() }
        function getVal(key) { return $('#f_' + key)?.value ?? '' }
        function saveEditor(event) { event.preventDefault(); submitEditor() }
        async function submitEditor() {
            try {
                const c = editorContext, b = { ...(c.base || {}) }; let obj = { ...b };
                if (formKind === 'dex') {
                    for (const k of ['name', 'type', 'image_url', 'club_logo_url', 'codename', 'catch_codename', 'template', 'description']) obj[k] = getVal(k).trim();
                    obj.rarity_score = Number(getVal('rarity_score')); obj.position = getVal('position').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
                } else if (formKind === 'pack') {
                    obj.name = getVal('name').trim(); obj.description = getVal('description'); obj.price = Number(getVal('price')); obj.rarity_min = Number(getVal('rarity_min')); obj.rarity_max = Number(getVal('rarity_max')); obj.limit = Number(getVal('limit')); obj.obtainable_only = getVal('obtainable_only'); obj.forced_special_event = getVal('forced_special_event').trim() || null; obj.special_odds = Number(getVal('special_odds')) / 100; obj.shop_enabled = $('#f_shop_enabled').checked; obj.evolutions_odds = { 0: Number(getVal('evo0')) / 100, 1: Number(getVal('evo1')) / 100, 2: Number(getVal('evo2')) / 100, 3: Number(getVal('evo3')) / 100 };
                    const allowedTemplates = [...document.querySelectorAll('#f_pack_templates_options input[type="checkbox"]:checked')].map(input => input.value).filter(Boolean);
                    if (allowedTemplates.length) obj.template = [...new Set(allowedTemplates)]; else delete obj.template;
                } else if (formKind === 'special') {
                    obj = { name: getVal('name').trim(), emoji: getVal('emoji').trim(), spawn_chance: Number(getVal('spawn_chance')) / 100 };
                } else {
                    obj.id = getVal('id').trim(); obj.name = getVal('name').trim(); obj.description = getVal('description'); obj.limit_per_player = Number(getVal('limit_per_player')); obj.obtainable_only = getVal('obtainable_only'); obj.requirements = window._editingRequirements || [];
                    const reward = { ...(b.reward || {}) }; reward.type = getVal('reward_type');
                    if (reward.type === 'specific_dex') reward.name = getVal('reward_dex_name').trim();
                    else if (reward.type === 'specific_pack') reward.name = getVal('reward_pack_name').trim();
                    else reward.name = getVal('reward_name').trim() || 'Random TSDEX Reward';
                    reward.amount = Number(getVal('reward_amount'));
                    if (!Number.isSafeInteger(reward.amount) || reward.amount < 1 || reward.amount > 100) throw Error('Reward quantity must be a whole number from 1 to 100.');
                    if (reward.type === 'pack') {
                        const pos = getVal('reward_position').split(',').map(x => x.trim().toUpperCase()).filter(Boolean); if (pos.length) reward.position = pos.length === 1 ? pos[0] : [...new Set(pos)]; else delete reward.position;
                        const templates = getVal('reward_template').split(',').map(x => x.trim()).filter(Boolean); if (templates.length) reward.template = templates.length === 1 ? templates[0] : [...new Set(templates)]; else delete reward.template;
                        const odds = {}; for (const line of getVal('reward_odds').split(/\n/)) { if (!line.trim()) continue; const [score, chance] = line.split(':'); if (score === undefined || chance === undefined || !Number.isFinite(Number(score.trim())) || !Number.isFinite(Number(chance.trim())) || Number(chance.trim()) < 0) throw Error('Rarity odds must use one numeric score:percentage per line.'); odds[score.trim()] = Number(chance.trim()) / 100; } if (Object.keys(odds).length) reward.odds = odds; else delete reward.odds;
                    } else { delete reward.position; delete reward.template; delete reward.odds; }
                    if (reward.type !== 'specific_pack') { const event = getVal('reward_special_event').trim(); if (event) reward.special_event = event; else delete reward.special_event; reward.evo_lvl = event ? 0 : Number(getVal('reward_evo_lvl')); }
                    else { delete reward.special_event; delete reward.evo_lvl; }
                    obj.reward = reward;
                }
                await api(c.url, { method: c.method, body: obj }); closeModal(); toast('Saved successfully'); loadPage();
            } catch (e) { toast(e.message, true) }
        }
        function closeModal() { $('#modalback').style.display = 'none'; editorContext = null; window._editingRequirements = [] }
        async function loadPage() { try { if (page === 'dashboard') await dashboard(); if (page === 'dexes') await dexes(); if (page === 'templates') await templates(); if (page === 'packs') await packs(); if (page === 'sbcs') await sbcs(); if (page === 'redeemCodes') await redeemCodesPage(); if (page === 'specialEvents') await specialEventsPage(); if (page === 'players') await players(); if (page === 'leagues') await leaguesPage(); if (page === 'seasonPass') await seasonPassPage(); if (page === 'userlogs') await userLogs(); if (page === 'audit') await audit(); if (page === 'settings') await settingsPage(); if (page === 'access') await accessPage() } catch (e) { $('#content').innerHTML = `<div class="box">${esc(e.message)}</div>` } }
        function stat(label, value) { return `<div class="stat"><div class="label">${esc(label)}</div><strong>${Number(value || 0).toLocaleString()}</strong></div>` }
        async function dashboard() { let d = await api('/api/overview'); const redeemStat = me?.role === 'admin' ? stat('Redeem codes', d.redeem_codes) : ''; const redeemAction = me?.role === 'admin' ? `<button onclick="setPage('redeemCodes')">Manage redeem codes</button>` : ''; $('#content').innerHTML = `<div class="cards">${stat('Players', d.players)}${stat('Master TSDEXes', d.dexes)}${stat('Card templates', d.templates)}${stat('Configured packs', d.packs)}${stat('SBC recipes', d.sbcs)}${redeemStat}${stat('Owned TSDEX instances', d.owned_dexes)}${stat('Packs in player inventories', d.owned_packs)}${stat('Audit entries', d.audit_entries)}</div><div class="box"><h3 style="margin:0 0 6px">Quick actions</h3><div class="toolbar"><button class="primary" onclick="setPage('dexes')">Manage TSDEXes</button><button onclick="setPage('packs')">Edit packs</button><button onclick="setPage('players')">Find a player</button><button onclick="setPage('templates')">Upload template</button>${redeemAction}</div><p class="hint">All admin-panel edits are saved as drafts first. The live bot and its data remain unchanged until a full administrator clicks Release changes. Drafts are kept on the server for six hours after the latest edit.</p></div>` }
        async function dexes() { let [d, t] = await Promise.all([api('/api/dexes'), api('/api/templates')]); window._dexes = d.items; window._templateItems = t.items || []; $('#content').innerHTML = `<div class="sectionhead"><div><h2>Master TSDEX catalogue <span class="pill">${d.items.length}</span></h2><div class="hint">Retire a DEX to stop new drops. Permanent deletion is blocked while copies are owned.</div></div><button class="primary" onclick="newDex()">+ Add TSDEX</button></div><div class="box" style="margin-bottom:14px"><div class="searchbar"><input class="search" id="dexSearch" type="search" placeholder="Search TSDEX name, type, position, rarity, template…" oninput="filterDexes(this.value)" autocomplete="off"><button type="button" onclick="clearDexSearch()">Clear</button><span class="tag" id="dexSearchCount">Showing ${d.items.length} of ${d.items.length} TSDEXes</span></div></div><div class="box tablewrap"><table id="dexTable"><thead><tr><th>Name</th><th>Rarity</th><th>Type</th><th>Positions</th><th>Template</th><th>Availability</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => { const search = [x.name, x.dex_id, x.type, (x.position || []).join(' '), x.template, x.rarity_score, x.obtainable ? 'obtainable' : 'retired'].join(' ').toLowerCase(); return `<tr data-search="${esc(search)}"><td><b>${esc(x.name)}</b></td><td>${esc(x.rarity_score)}</td><td>${esc(x.type || '—')}</td><td>${esc((x.position || []).join(', ') || '—')}</td><td>${esc((x.template || 'default').split('/').pop())}</td><td><span class="pill ${x.obtainable ? 'green' : 'red'}">${x.obtainable ? 'Obtainable' : 'Retired'}</span></td><td><div class="actions"><button onclick="editDex(${x.index})">Edit</button><button onclick="uploadDexImage(${x.index})">Upload image</button><button onclick="toggleDex(${x.index},${x.obtainable ? 'false' : 'true'})">${x.obtainable ? 'Retire' : 'Make obtainable'}</button><button class="danger" onclick="deleteDex(${x.index})">Delete</button></div></td></tr>` }).join('')}</tbody></table></div>` }
        function filterDexes(query) { const q = String(query || '').trim().toLowerCase(); const rows = [...document.querySelectorAll('#dexTable tbody tr')]; let visible = 0; for (const row of rows) { const match = !q || (row.dataset.search || '').includes(q); row.style.display = match ? '' : 'none'; if (match) visible++ } const count = $('#dexSearchCount'); if (count) count.textContent = `Showing ${visible} of ${rows.length} TSDEXes` }
        function clearDexSearch() { const input = $('#dexSearch'); if (input) { input.value = ''; filterDexes(''); input.focus() } }
        function filterTable(id, q) { document.querySelectorAll('#' + id + ' tbody tr').forEach(r => r.style.display = r.dataset.search.includes(q.toLowerCase()) ? '' : 'none') }
        async function uploadDexImage(i) { const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp'; input.onchange = async () => { if (!input.files?.[0]) return; const fd = new FormData(); fd.append('file', input.files[0]); try { const r = await fetch('/api/dexes/' + i + '/image', { method: 'POST', body: fd, headers: { 'X-CSRF-Token': csrf }, credentials: 'same-origin' }); const d = await r.json(); if (!r.ok) throw Error(d.error || 'Upload failed'); if (d.staged) { window._panelStageToast = true; refreshChangeDock().catch(() => { }) } toast('Card image uploaded'); dexes() } catch (e) { toast(e.message, true) } }; input.click() }
        function newDex() { openEditor('Add TSDEX', { name: 'New Player', rarity_score: 1.0, image_url: '', codename: '', description: '', type: 'player', position: ['atk'] }, { url: '/api/dexes', method: 'POST' }) } function editDex(i) { let x = window._dexes.find(x => x.index === i); if (x) { let v = { ...x }; delete v.index; delete v.obtainable; delete v.owned_count; openEditor('Edit ' + x.name, v, { url: '/api/dexes/' + i, method: 'PUT' }) } }
        async function toggleDex(i, obtainable) { let x = window._dexes.find(x => x.index === i); if (!x) return; let action = obtainable ? 'make obtainable' : 'retire'; if (!confirm(`${action} ${x.name}?`)) return; try { await api('/api/dexes/' + i + '/availability', { method: 'POST', body: { obtainable } }); toast('DEX availability updated'); dexes() } catch (e) { toast(e.message, true) } } async function deleteDex(i) { let x = window._dexes.find(x => x.index === i); if (!x) return; if (!confirm(`Permanently remove ${x.name} from the master catalogue? This is only allowed when nobody owns a copy.`)) return; try { await api('/api/dexes/' + i, { method: 'DELETE' }); toast('Master DEX removed'); dexes() } catch (e) { toast(e.message, true) } }
        async function templates() { let d = await api('/api/templates'); $('#content').innerHTML = `<div class="sectionhead"><div><h2>Template registry <span class="pill">${d.items.length}</span></h2><div class="hint">Uploads are stored under assets/card_templates/ and mapped in card_templates.json.</div></div></div><div class="box" style="margin-bottom:15px"><h3 style="margin-top:0">Upload / replace template</h3><form id="uploadForm" class="fieldgrid"><div class="field"><label>Template key (letters, numbers, underscores)</label><input name="key" placeholder="TOTY_2027" required></div><div class="field"><label>Image file (PNG, JPEG, WEBP)</label><input name="file" type="file" accept="image/png,image/jpeg,image/webp" required></div><div><button class="primary" type="submit">Upload template</button></div></form></div><div class="box tablewrap"><table><thead><tr><th>Preview</th><th>Key</th><th>File path</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => `<tr><td>${x.preview ? `<img class="templateimg" src="${esc(x.preview)}">` : '—'}</td><td><b>${esc(x.key)}</b></td><td>${esc(x.path)}</td><td><button class="danger" onclick="deleteTemplate(${jsAttr(x.key)})">Remove mapping</button></td></tr>`).join('')}</tbody></table></div>`; $('#uploadForm').onsubmit = uploadTemplate }
        async function uploadTemplate(e) { e.preventDefault(); let f = new FormData(e.target); try { let r = await fetch('/api/templates', { method: 'POST', body: f, headers: { 'X-CSRF-Token': csrf }, credentials: 'same-origin' }); let d = await r.json(); if (!r.ok) throw Error(d.error || 'Upload failed'); if (d.staged) { window._panelStageToast = true; refreshChangeDock().catch(() => { }) } toast('Template uploaded'); templates() } catch (e) { toast(e.message, true) } }
        async function deleteTemplate(key) { if (!confirm('Remove the ' + key + ' template mapping? The uploaded image file will be kept on disk.')) return; try { await api('/api/templates/' + encodeURIComponent(key), { method: 'DELETE' }); toast('Template mapping removed'); templates() } catch (e) { toast(e.message, true) } }
        async function packs() { let [d, se, t] = await Promise.all([api('/api/packs'), api('/api/special-events'), api('/api/templates')]); window._packs = d.items || []; window._specialEvents = se.items || []; window._templateItems = t.items || []; $('#content').innerHTML = `<div class="sectionhead"><div><h2>Pack configuration <span class="pill">${d.items.length}</span></h2><div class="hint">Hide packs from the shop with shop_enabled=false. Existing owners can still open them. Template filters restrict the cards a pack can draw.</div></div><div class="toolbar"><button class="primary" onclick="newPack()">+ Add pack</button></div></div><div class="box tablewrap"><table><thead><tr><th>Pack</th><th>Price</th><th>Rarity range</th><th>Template filter</th><th>Daily limit</th><th>Shop</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => { const selected = Array.isArray(x.template) ? x.template : (x.template ? [x.template] : []); const labels = selected.map(path => (window._templateItems || []).find(item => item.path === path)?.key || String(path).split('/').pop()); return `<tr><td><b>${esc(x.name)}</b><div class="muted">${esc(x.description || '')}</div></td><td>${Number(x.price || 0).toLocaleString()}</td><td>${esc(x.rarity_min ?? '—')} – ${esc(x.rarity_max ?? '—')}</td><td>${esc(labels.length ? labels.join(', ') : 'Any template')}</td><td>${esc(x.limit ?? '—')}</td><td><span class="pill ${x.shop_enabled === false ? 'red' : 'green'}">${x.shop_enabled === false ? 'Hidden' : 'Visible'}</span></td><td><div class="actions"><button onclick="editPack(${jsAttr(x.name)})">Edit</button><button onclick="togglePack(${jsAttr(x.name)},${x.shop_enabled === false ? 'true' : 'false'})">${x.shop_enabled === false ? 'Show' : 'Hide'}</button><button class="danger" onclick="deletePack(${jsAttr(x.name)})">Delete</button></div></td></tr>` }).join('')}</tbody></table></div>` }
        function newPack() { openEditor('Add pack', { name: 'New Pack', rarity_min: 1, rarity_max: 10, price: 100, description: '', limit: 1000, shop_enabled: true, obtainable_only: 'only_obtainable', evolutions_odds: { 0: 0.95, 1: 0.03, 2: 0.015, 3: 0.005 }, special_odds: 0.01 }, { url: '/api/packs', method: 'POST' }) } function editPack(n) { let x = window._packs.find(x => x.name === n); if (x) { let v = { ...x }; openEditor('Edit ' + n, v, { url: '/api/packs/' + encodeURIComponent(n), method: 'PUT' }) } }
        async function togglePack(n, v) { let x = window._packs.find(x => x.name === n); let data = { ...x }; delete data.name; data.shop_enabled = v; try { await api('/api/packs/' + encodeURIComponent(n), { method: 'PUT', body: data }); toast('Shop visibility updated'); packs() } catch (e) { toast(e.message, true) } } async function deletePack(n) { if (!confirm('Delete ' + n + ' configuration? Players who already own this pack will no longer be able to open it. Prefer Hide to preserve opening.')) return; try { await api('/api/packs/' + encodeURIComponent(n), { method: 'DELETE' }); toast('Pack configuration deleted'); packs() } catch (e) { toast(e.message, true) } }
        async function sbcs() { let [d, packsData, eventsData, dexData, templatesData] = await Promise.all([api('/api/sbcs'), api('/api/packs'), api('/api/special-events'), api('/api/dexes'), api('/api/templates')]); window._sbcs = d.items; window._packs = packsData.items || []; window._specialEvents = eventsData.items || []; window._dexes = dexData.items || []; window._templateItems = templatesData.items || []; $('#content').innerHTML = `<div class="sectionhead"><div><h2>SBC recipes <span class="pill">${d.items.length}</span></h2><div class="hint">Use the form editor to add card requirements and configure random TSDEX, specific TSDEX, or configured-pack rewards. Random reward filters can be stacked together.</div></div><button class="primary" onclick="newSbc()">+ Add SBC</button></div><div class="box tablewrap"><table><thead><tr><th>ID</th><th>Name</th><th>Description</th><th>Limit/player</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => `<tr><td><code>${esc(x.id)}</code></td><td><b>${esc(x.name || x.id)}</b></td><td>${esc(x.description || '')}</td><td>${esc(x.limit_per_player ?? '—')}</td><td><div class="actions"><button onclick="editSbc(${jsAttr(x.id)})">Edit</button><button class="danger" onclick="deleteSbc(${jsAttr(x.id)})">Delete</button></div></td></tr>`).join('')}</tbody></table></div>` }
        function newSbc() { openEditor('Add SBC recipe', { name: 'New SBC', requirements: [], description: '', limit_per_player: 1, obtainable_only: 'true', reward: { type: 'pack', name: 'Reward', amount: 1 } }, { url: '/api/sbcs', method: 'POST' }) } function editSbc(n) { let x = window._sbcs.find(x => x.id === n); if (x) { let v = { ...x }; openEditor('Edit ' + n, v, { url: '/api/sbcs/' + encodeURIComponent(n), method: 'PUT' }) } } async function deleteSbc(n) { if (!confirm('Delete SBC ' + n + '?')) return; try { await api('/api/sbcs/' + encodeURIComponent(n), { method: 'DELETE' }); toast('SBC removed'); sbcs() } catch (e) { toast(e.message, true) } }
        async function redeemCodesPage() {
            const [d, dexData, templateData, packData, eventData] = await Promise.all([
                api('/api/redeem-codes'), api('/api/dexes'), api('/api/templates'), api('/api/packs'), api('/api/special-events')
            ]);
            window._redeemCodes = d.items || [];
            window._redeemDexes = dexData.items || [];
            window._redeemTemplates = templateData.items || [];
            window._redeemPacks = packData.items || [];
            window._redeemEvents = eventData.items || [];
            window._redeemRewards = [{ type: 'credit', amount: 500 }];

            $('#content').innerHTML = `
                <div class="sectionhead"><div><h2>Redeem codes <span class="pill">${d.items.length}</span></h2><div class="hint">One code can grant several reward configurations at once. Each card reward can have its own filters, event and evolution level.</div></div></div>
                <div class="box" style="margin-bottom:15px">
                    <h3 style="margin:0 0 12px">Create redeem code</h3>
                    <div class="fieldgrid">
                        <div class="formfield"><label for="redeemCodeInput">Code</label><input id="redeemCodeInput" maxlength="64" placeholder="e.g. CHRISTMAS2026" autocomplete="off"></div>
                        <div class="formfield"><label>Claim mode</label><label class="formcheck"><input id="redeemOneTime" type="checkbox"><span><b>Global one-time code</b><span class="formhelp">Only the first player can claim this code.</span></span></label></div>
                    </div>
                    <div class="reward-config-heading"><div><h3>Reward configurations</h3><div class="formhelp">Rewards are all granted together. You can mix credits, filtered TSDEXes, specific cards and configured packs.</div></div><button type="button" onclick="addRedeemRewardConfig()">+ Add reward</button></div>
                    <div id="redeemRewardConfigs" class="reward-config-list"></div>
                    <div class="toolbar" style="margin-top:14px"><button class="primary" onclick="addRedeemCode()">+ Create redeem code</button></div>
                </div>
                <div class="box tablewrap"><table><thead><tr><th>Code</th><th>Rewards</th><th>Claim mode</th><th>Claims</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => `<tr><td><b><code>${esc(x.code)}</code></b></td><td>${esc(x.prize_label)}<div class="muted">${Number(x.reward_count || 1)} reward configuration(s)</div></td><td>${x.one_time_global ? '<span class="pill">Global one-time</span>' : 'Once per player'}</td><td>${Number(x.claimed_count || 0).toLocaleString()}</td><td><button class="danger" onclick="removeRedeemCode(${jsAttr(x.code)})">Remove</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No redeem codes configured.</td></tr>'}</tbody></table></div>`;
            renderRedeemRewardConfigs();
        }

        function redeemSelectOptions(items, valueKey, labelFn, selected, emptyLabel) {
            const opts = [`<option value="">${esc(emptyLabel)}</option>`];
            for (const item of (items || [])) {
                const value = String(item[valueKey] ?? '');
                opts.push(`<option value="${esc(value)}" ${String(selected ?? '') === value ? 'selected' : ''}>${esc(labelFn(item))}</option>`);
            }
            return opts.join('');
        }
        function redeemRewardField(index, key, label, value, type = 'text', extra = '') {
            const id = `redeemReward_${index}_${key}`;
            if (type === 'select') return `<div class="formfield"><label for="${id}">${esc(label)}</label><select id="${id}" data-reward-index="${index}" data-reward-key="${key}" ${extra}>${value}</select></div>`;
            if (type === 'textarea') return `<div class="formfield full"><label for="${id}">${esc(label)}</label><textarea id="${id}" data-reward-index="${index}" data-reward-key="${key}" ${extra}>${esc(value ?? '')}</textarea></div>`;
            return `<div class="formfield"><label for="${id}">${esc(label)}</label><input id="${id}" type="${type}" value="${esc(value ?? '')}" data-reward-index="${index}" data-reward-key="${key}" ${extra}></div>`;
        }
        function renderRedeemRewardConfigs() {
            const host = $('#redeemRewardConfigs');
            if (!host) return;
            const rewards = window._redeemRewards || [];
            if (!rewards.length) {
                host.innerHTML = '<div class="empty reward-empty">No rewards added yet. Use “Add reward” to configure this code.</div>';
                return;
            }
            host.innerHTML = rewards.map((reward, index) => {
                const type = reward.type || 'credit';
                const typeOptions = [
                    { value: 'credit', label: 'Scout Credits' },
                    { value: 'pack', label: 'Random TSDEX (filtered)' },
                    { value: 'specific_dex', label: 'Specific TSDEX' },
                    { value: 'specific_pack', label: 'Configured pack (add to inventory)' }
                ].map(o => `<option value="${o.value}" ${type === o.value ? 'selected' : ''}>${o.label}</option>`).join('');
                let fields = redeemRewardField(index, 'type', 'Reward type', typeOptions, 'select', `onchange="changeRedeemRewardType(${index},this.value)"`);
                if (type === 'credit') {
                    fields += redeemRewardField(index, 'amount', 'Scout Credits to grant', reward.amount ?? 500, 'number', 'min="1" max="1000000000" step="1"');
                } else if (type === 'specific_pack') {
                    fields += redeemRewardField(index, 'name', 'Configured pack', redeemSelectOptions(window._redeemPacks, 'name', x => x.name, reward.name, 'Choose a pack'), 'select');
                    fields += redeemRewardField(index, 'amount', 'Pack quantity', reward.amount ?? 1, 'number', 'min="1" max="100" step="1"');
                } else if (type === 'specific_dex') {
                    fields += redeemRewardField(index, 'name', 'TSDEX to award', reward.name || '', 'text', `list="redeemDexOptions_${index}" placeholder="Search TSDEX catalogue…"`);
                    fields += `<datalist id="redeemDexOptions_${index}">${(window._redeemDexes || []).map(x => `<option value="${esc(x.name)}"></option>`).join('')}</datalist>`;
                    fields += redeemRewardField(index, 'amount', 'Card quantity', reward.amount ?? 1, 'number', 'min="1" max="100" step="1"');
                } else if (type === 'pack') {
                    fields += redeemRewardField(index, 'amount', 'Number of TSDEXes', reward.amount ?? 1, 'number', 'min="1" max="100" step="1"');
                    fields += redeemRewardField(index, 'position', 'Position filter (comma separated)', Array.isArray(reward.position) ? reward.position.join(', ') : (reward.position || ''), 'text', 'placeholder="e.g. GK, DEF"');
                    const templateText = Array.isArray(reward.template) ? reward.template.join(', ') : (reward.template || '');
                    fields += redeemRewardField(index, 'template', 'Template filter (comma separated)', templateText, 'text', `list="redeemTemplateOptions_${index}" placeholder="e.g. TOTY, DUOTRIO"`);
                    fields += `<datalist id="redeemTemplateOptions_${index}">${(window._redeemTemplates || []).map(x => `<option value="${esc(x.key)}"></option>`).join('')}</datalist>`;
                    fields += redeemRewardField(index, 'odds', 'Rarity odds (optional)', (typeof reward.odds === 'string' ? reward.odds : Object.entries(reward.odds || {}).map(([score, chance]) => `${score}:${Number(chance) * 100}`).join('\n')), 'textarea', 'rows="4" placeholder="One score:percentage per line, e.g. 0.1:5"');
                    const poolIsObtainable = String(reward.obtainable_only ?? 'true') !== 'false';
                    const poolOptions = `<option value="true" ${poolIsObtainable ? 'selected' : ''}>Obtainable TSDEXes only</option><option value="false" ${!poolIsObtainable ? 'selected' : ''}>All TSDEXes, including unobtainable</option>`;
                    fields += redeemRewardField(index, 'obtainable_only', 'Card pool', poolOptions, 'select');
                }
                if (type === 'pack' || type === 'specific_dex') {
                    const eventOptions = redeemSelectOptions(window._redeemEvents, 'name', x => `${x.emoji || '✨'} ${x.name}`, reward.special_event, 'No special event');
                    fields += redeemRewardField(index, 'special_event', 'Special event', eventOptions, 'select');
                    const evoOptions = [0, 1, 2, 3].map(n => `<option value="${n}" ${Number(reward.evo_lvl || 0) === n ? 'selected' : ''}>${n === 0 ? 'Base (0)' : `Evolution level ${n}`}</option>`).join('');
                    fields += redeemRewardField(index, 'evo_lvl', 'Evolution level', evoOptions, 'select');
                    fields += `<div class="formhelp full">A selected special event is applied to every awarded card and forces base evolution, since special-event cards cannot evolve.</div>`;
                }
                return `<section class="reward-config"><div class="reward-config-top"><div><b>Reward #${index + 1}</b><span class="muted">${type === 'pack' ? 'Filtered random-card reward' : type === 'specific_dex' ? 'Specific card reward' : type === 'specific_pack' ? 'Inventory pack reward' : 'Currency reward'}</span></div><button type="button" class="danger" onclick="removeRedeemRewardConfig(${index})" ${rewards.length === 1 ? 'disabled' : ''}>Remove</button></div><div class="fieldgrid reward-config-fields">${fields}</div></section>`;
            }).join('');
        }
        function syncRedeemRewardInputs(skip = null) {
            for (const input of document.querySelectorAll('[data-reward-index][data-reward-key]')) {
                const index = Number(input.dataset.rewardIndex), key = input.dataset.rewardKey;
                if (skip && skip.index === index && skip.key === key) continue;
                const reward = window._redeemRewards?.[index];
                if (!reward) continue;
                reward[key] = input.type === 'checkbox' ? input.checked : input.value;
            }
        }
        function changeRedeemRewardType(index, type) {
            const previousType = window._redeemRewards[index]?.type;
            syncRedeemRewardInputs({ index, key: 'type' });
            const old = window._redeemRewards[index] || {};
            const amount = previousType === type ? old.amount : (type === 'credit' ? 500 : 1);
            window._redeemRewards[index] = { ...old, type, amount };
            renderRedeemRewardConfigs();
        }
        function addRedeemRewardConfig() {
            syncRedeemRewardInputs();
            window._redeemRewards.push({ type: 'pack', amount: 1, position: '', template: '', odds: {}, obtainable_only: true, evo_lvl: 0 });
            renderRedeemRewardConfigs();
        }
        function removeRedeemRewardConfig(index) {
            syncRedeemRewardInputs();
            window._redeemRewards.splice(index, 1);
            renderRedeemRewardConfigs();
        }
        function collectRedeemRewardConfigs() {
            syncRedeemRewardInputs();
            return (window._redeemRewards || []).map((raw, index) => {
                const reward = { type: raw.type };
                const amount = Number(raw.amount);
                if (!Number.isSafeInteger(amount) || amount < 1 || amount > (raw.type === 'credit' ? 1000000000 : 100)) throw Error(`Reward #${index + 1}: enter a valid ${raw.type === 'credit' ? 'credit amount' : 'quantity'}.`);
                reward.amount = amount;
                if (raw.type === 'specific_pack' || raw.type === 'specific_dex') {
                    reward.name = String(raw.name || '').trim();
                    if (!reward.name) throw Error(`Reward #${index + 1}: select a ${raw.type === 'specific_pack' ? 'configured pack' : 'TSDEX'}.`);
                }
                if (raw.type === 'pack') {
                    const positions = String(raw.position || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
                    const templates = String(raw.template || '').split(',').map(x => x.trim()).filter(Boolean);
                    reward.position = [...new Set(positions)];
                    reward.template = [...new Set(templates)];
                    const odds = {};
                    for (const line of String(raw.odds || '').split(/\r?\n/)) {
                        if (!line.trim()) continue;
                        const parts = line.split(':');
                        if (parts.length !== 2 || !Number.isFinite(Number(parts[0].trim())) || !Number.isFinite(Number(parts[1].trim())) || Number(parts[1].trim()) < 0) throw Error(`Reward #${index + 1}: rarity odds must use score:percentage per line.`);
                        odds[Number(parts[0].trim())] = Number(parts[1].trim()) / 100;
                    }
                    reward.odds = odds;
                    reward.obtainable_only = String(raw.obtainable_only ?? 'true') !== 'false';
                }
                if (raw.type === 'pack' || raw.type === 'specific_dex') {
                    reward.special_event = String(raw.special_event || '').trim();
                    reward.evo_lvl = reward.special_event ? 0 : Number(raw.evo_lvl || 0);
                    if (![0, 1, 2, 3].includes(reward.evo_lvl)) throw Error(`Reward #${index + 1}: invalid evolution level.`);
                }
                return reward;
            });
        }
        async function addRedeemCode() {
            const code = $('#redeemCodeInput').value.trim().toUpperCase();
            if (!code) return toast('Enter a redeem code.', true);
            let rewards;
            try { rewards = collectRedeemRewardConfigs(); }
            catch (e) { return toast(e.message, true); }
            if (!rewards.length) return toast('Add at least one reward configuration.', true);
            try {
                await api('/api/redeem-codes', { method: 'POST', body: { code, rewards, one_time_global: $('#redeemOneTime').checked } });
                toast(`Redeem code created with ${rewards.length} reward configuration(s)`);
                redeemCodesPage();
            } catch (e) { toast(e.message, true); }
        }
        async function removeRedeemCode(code) {
            if (!confirm(`Remove redeem code ${code}? Players will no longer be able to claim it.`)) return;
            try { await api(`/api/redeem-codes/${encodeURIComponent(code)}`, { method: 'DELETE' }); toast('Redeem code removed'); redeemCodesPage(); }
            catch (e) { toast(e.message, true); }
        }
        async function specialEventsPage() { const d = await api('/api/special-events'); window._specialEvents = d.items || []; const total = window._specialEvents.reduce((sum, x) => sum + Number(x.spawn_chance || 0), 0); $('#content').innerHTML = `<div class="sectionhead"><div><h2>Special event registry <span class="pill">${d.items.length}</span></h2><div class="hint">Manage the events used by catches, packs and special-event filters. Combined global spawn chance: ${(total * 100).toFixed(2)}%.</div></div><button class="primary" onclick="newSpecialEvent()">+ Add special event</button></div><div class="notice">An event with 0% chance is still available for guaranteed-event packs and manual admin assignments, but will not spawn randomly. Total spawn chance cannot exceed 100%.</div><div class="box tablewrap" style="margin-top:14px"><table><thead><tr><th>Event</th><th>Emoji</th><th>Spawn chance</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => `<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.emoji)}</td><td>${(Number(x.spawn_chance || 0) * 100).toFixed(2)}%</td><td><div class="actions"><button onclick="editSpecialEvent(${jsAttr(x.name)})">Edit</button><button class="danger" onclick="deleteSpecialEvent(${jsAttr(x.name)})">Delete</button></div></td></tr>`).join('') || '<tr><td colspan="4" class="empty">No special events configured.</td></tr>'}</tbody></table></div>` }
        function newSpecialEvent() { openEditor('Add special event', { name: 'New Event', emoji: '✨', spawn_chance: 0 }, { url: '/api/special-events', method: 'POST' }) }
        function editSpecialEvent(name) { const x = (window._specialEvents || []).find(e => e.name === name); if (x) openEditor('Edit ' + name, { ...x }, { url: '/api/special-events/' + encodeURIComponent(name), method: 'PUT' }) }
        async function deleteSpecialEvent(name) { if (!confirm('Delete special event ' + name + '? Existing cards keep their event label, but packs guaranteeing this event must be updated first.')) return; try { await api('/api/special-events/' + encodeURIComponent(name), { method: 'DELETE' }); toast('Special event removed'); specialEventsPage() } catch (e) { toast(e.message, true) } }
        function passRewardCard(tier, level, reward) {
            const prefix = `pass_${tier}_${level}`;
            const type = reward?.type || 'credits';
            const rewardTypeOptions = [
                { value: 'credits', label: 'Scout Credits' },
                { value: 'pack', label: 'Random TSDEX pack' },
                { value: 'evo_pack', label: 'Evo-Pack' },
                { value: 'specific', label: 'Specific TSDEX' },
            ];
            const options = rewardTypeOptions.map(option => `<option value="${option.value}" ${type === option.value ? 'selected' : ''}>${option.label}</option>`).join('');
            return `<div class="box pass-reward-card">
                <div class="sectionhead"><div><h3 style="margin:0">Level ${level}</h3><div class="hint">${tier === 'silver' ? 'Silver' : 'Gold'} reward</div></div><span class="pill">${Number(window._seasonPassData.level_thresholds[level - 1] || 0).toLocaleString()} XP</span></div>
                <div class="fieldgrid">
                    <div class="formfield"><label for="${prefix}_type">Reward type</label><select id="${prefix}_type" onchange="togglePassRewardFields('${tier}',${level})">${options}</select></div>
                    <div class="formfield" data-pass-field="${prefix}_amount"><label for="${prefix}_amount">Quantity / amount</label><input id="${prefix}_amount" type="number" min="1" step="1" value="${Number(reward?.amount ?? 1)}"></div>
                    <div class="formfield" data-pass-field="${prefix}_rarity"><label for="${prefix}_rarity">Maximum rarity score</label><input id="${prefix}_rarity" type="number" min="0.001" max="25" step="0.001" value="${Number(reward?.rarity_max ?? 0.1)}"></div>
                    <div class="formfield" data-pass-field="${prefix}_better"><label for="${prefix}_better">Better-card chance (%)</label><input id="${prefix}_better" type="number" min="0" max="100" step="0.1" value="${Number(reward?.better_chance ?? 0.5) * 100}"></div>
                    <div class="formfield" data-pass-field="${prefix}_evo"><label for="${prefix}_evo">Evolution level</label><select id="${prefix}_evo"><option value="0" ${Number(reward?.evo_lvl || 0) === 0 ? 'selected' : ''}>Base (0)</option><option value="1" ${Number(reward?.evo_lvl || 0) === 1 ? 'selected' : ''}>Level 1</option><option value="2" ${Number(reward?.evo_lvl || 0) === 2 ? 'selected' : ''}>Level 2</option><option value="3" ${Number(reward?.evo_lvl || 0) === 3 ? 'selected' : ''}>Level 3</option></select></div>
                    <div class="formfield" data-pass-field="${prefix}_dex"><label for="${prefix}_dex">Specific TSDEX</label><input id="${prefix}_dex" list="passDexOptions" autocomplete="off" placeholder="Search the TSDEX catalogue…" value="${esc(reward?.name || '')}"></div>
                </div>
            </div>`;
        }
        function togglePassRewardFields(tier, level) {
            const prefix = `pass_${tier}_${level}`;
            const type = document.getElementById(`${prefix}_type`)?.value || 'credits';
            const show = (field, visible) => { const node = document.querySelector(`[data-pass-field="${prefix}_${field}"]`); if (node) node.style.display = visible ? '' : 'none'; };
            show('amount', type !== 'specific');
            show('rarity', type === 'pack' || type === 'evo_pack');
            show('better', type === 'pack' || type === 'evo_pack');
            show('evo', type === 'evo_pack');
            show('dex', type === 'specific');
        }
        async function seasonPassPage() {
            const d = await api('/api/season-pass');
            window._seasonPassData = d;
            const thresholds = (d.level_thresholds || []).map((value, index) => `<div class="formfield"><label for="passThreshold${index + 1}">Level ${index + 1} XP</label><input id="passThreshold${index + 1}" type="number" min="1" max="2000000000" step="1" value="${Number(value)}"></div>`).join('');
            const dexOptions = (d.dex_names || []).map(name => `<option value="${esc(name)}"></option>`).join('');
            const silver = Array.from({ length: 5 }, (_, index) => passRewardCard('silver', index + 1, (d.silver_rewards || {})[String(index + 1)] || {})).join('');
            const gold = Array.from({ length: 5 }, (_, index) => passRewardCard('gold', index + 1, (d.gold_rewards || {})[String(index + 1)] || {})).join('');
            $('#content').innerHTML = `
                <div class="cards">${stat('Players with records', Number(d.player_count || 0).toLocaleString())}${stat('Pass levels', '5')}${stat('Silver rewards', '5')}${stat('Gold rewards', '5')}</div>
                <div class="sectionhead"><div><h2>Season Pass configuration</h2><div class="hint">Edit shared XP thresholds and the rewards granted at each milestone. Changes remain drafts until Release changes is clicked.</div></div><button onclick="seasonPassPage()">Refresh</button></div>
                <div class="box"><h3 style="margin-top:0">Level XP thresholds</h3><div class="fieldgrid">${thresholds}</div><div class="formhelp">A player reaches a level after earning its configured total Pass XP. Thresholds must increase from Level 1 to Level 5.</div></div>
                <datalist id="passDexOptions">${dexOptions}</datalist>
                <div class="sectionhead"><div><h2>🥈 Silver Pass rewards</h2><div class="hint">These rewards are available to every player.</div></div></div>
                <div class="playergrid">${silver}</div>
                <div class="sectionhead"><div><h2>🥇 Gold Pass rewards</h2><div class="hint">These additional rewards are available to players with Gold Pass.</div></div></div>
                <div class="playergrid">${gold}</div>
                <div class="toolbar" style="margin-top:14px"><button class="primary" onclick="saveSeasonPassConfig()">Save pass configuration</button></div>
                <div class="box" style="margin-top:22px;border-color:#6d3441"><div class="sectionhead"><div><h3 style="margin:0">Global pass reset</h3><div class="hint">Resets XP and claimed-level markers for every stored player. This does not remove Gold Pass ownership unless selected.</div></div></div>
                    <label class="formcheck"><input id="passResetRemoveGold" type="checkbox"><span><b>Also remove Gold Pass from everyone</b><span class="formhelp">Leave unchecked to preserve all Gold Pass ownership.</span></span></label>
                    <button class="danger" style="margin-top:12px" onclick="resetSeasonPass()">Stage global pass reset</button>
                </div>`;
            for (const tier of ['silver', 'gold']) for (let level = 1; level <= 5; level++) togglePassRewardFields(tier, level);
        }
        function collectPassReward(tier, level) {
            const prefix = `pass_${tier}_${level}`;
            const type = document.getElementById(`${prefix}_type`).value;
            if (type === 'specific') {
                const name = document.getElementById(`${prefix}_dex`).value.trim();
                if (!name || !(window._seasonPassData.dex_names || []).some(value => value.toLowerCase() === name.toLowerCase())) throw Error(`${tier} Level ${level}: choose a TSDEX from the catalogue.`);
                return { type, name };
            }
            const amount = Number(document.getElementById(`${prefix}_amount`).value);
            const amountMax = type === 'credits' ? 1000000000 : 1000;
            if (!Number.isSafeInteger(amount) || amount < 1 || amount > amountMax) throw Error(`${tier} Level ${level}: amount must be a whole number from 1 to ${amountMax.toLocaleString()}.`);
            if (type === 'credits') return { type, amount };
            const rarityMax = Number(document.getElementById(`${prefix}_rarity`).value);
            const betterChance = Number(document.getElementById(`${prefix}_better`).value);
            if (!Number.isFinite(rarityMax) || rarityMax <= 0 || rarityMax > 25) throw Error(`${tier} Level ${level}: maximum rarity must be above 0 and at most 25.`);
            if (!Number.isFinite(betterChance) || betterChance < 0 || betterChance > 100) throw Error(`${tier} Level ${level}: better-card chance must be between 0 and 100%.`);
            const reward = { type, amount, rarity_max: rarityMax, better_chance: betterChance / 100 };
            if (type === 'evo_pack') reward.evo_lvl = Number(document.getElementById(`${prefix}_evo`).value);
            return reward;
        }
        async function saveSeasonPassConfig() {
            try {
                const levelThresholds = Array.from({ length: 5 }, (_, index) => Number(document.getElementById(`passThreshold${index + 1}`).value));
                if (levelThresholds.some((value, index) => !Number.isSafeInteger(value) || value < 1 || value > 2000000000 || (index > 0 && value <= levelThresholds[index - 1]))) throw Error('Level XP thresholds must be positive whole numbers and increase from Level 1 to Level 5.');
                const silverRewards = {}, goldRewards = {};
                for (let level = 1; level <= 5; level++) {
                    silverRewards[String(level)] = collectPassReward('silver', level);
                    goldRewards[String(level)] = collectPassReward('gold', level);
                }
                await api('/api/season-pass', { method: 'PUT', body: { level_thresholds: levelThresholds, silver_rewards: silverRewards, gold_rewards: goldRewards } });
                toast('Season Pass configuration staged');
            } catch (e) { toast(e.message, true); }
        }
        async function resetSeasonPass() {
            const removeGold = $('#passResetRemoveGold').checked;
            const warning = 'This stages a reset of pass XP and all Silver/Gold claimed levels for every stored player.' + (removeGold ? '\n\nGold Pass ownership will ALSO be removed from everyone.' : '\n\nGold Pass ownership will be preserved.') + '\n\nThe reset only takes effect after a full administrator releases pending changes. Continue?';
            if (!confirm(warning)) return;
            try {
                await api('/api/season-pass/reset', { method: 'POST', body: { remove_gold_pass: removeGold } });
                toast('Global pass reset staged');
            } catch (e) { toast(e.message, true); }
        }

        async function leaguesPage() {
            const d = await api('/api/leagues'); window._leagueData = d; const q = $('#leagueSearch')?.value?.trim().toLowerCase() || '';
            const rows = (d.items || []).filter(x => !q || x.id.includes(q) || x.label.toLowerCase().includes(q) || x.tier.toLowerCase().includes(q));
            const tiers = (d.tiers || []).map(t => `<div class="inventoryitem"><span><b>${esc(t.name)}</b><div class="muted">${Number(t.min).toLocaleString()}${t.max != null ? ' – ' + Number(t.max).toLocaleString() : '+'} Elo</div></span><span class="pill">${esc((d.rewards || {})[t.name]?.credits || 0)} credits</span></div>`).join('');
            $('#content').innerHTML = `<div class="cards">${stat('Ranked players', (d.items || []).length)}${stat('Players in queue', d.queue_count || 0)}${stat('Current month', d.month || '—')}${stat('Queue lifetime', '6 hours')}</div>
 <div class="sectionhead"><div><h2>Ranked leaderboard</h2><div class="hint">Live Elo and ranked records. Admin changes are staged until Release changes is clicked.</div></div><div class="toolbar"><input id="leagueSearch" class="search" placeholder="Search player, Discord ID or league…" value="${esc(q)}"><button class="primary" onclick="leaguesPage()">Search</button><button onclick="leaguesPage()">Refresh</button></div></div>
 <div class="box tablewrap"><table><thead><tr><th>Player</th><th>League</th><th>Elo</th><th>Ranked W/D/L</th><th>Matches</th><th>Avg rarity</th><th>Actions</th></tr></thead><tbody>${rows.map(x => `<tr><td><b>${esc(x.label)}</b><div class="muted">${esc(x.id)}</div></td><td>${esc(x.tier)}</td><td><b>${Number(x.elo).toLocaleString()}</b></td><td>${x.wins}/${x.draws}/${x.losses}</td><td>${x.ranked_played}</td><td>${Number(x.team_rarity).toFixed(2)}</td><td><div class="actions"><button onclick="viewPlayer('${esc(x.id)}')">Player</button><button onclick="setLeagueElo('${esc(x.id)}',${Number(x.elo)})">Set Elo</button></div></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No ranked players match this search.</td></tr>'}</tbody></table></div>
 <div class="playergrid" style="margin-top:14px"><div class="box"><h3 style="margin-top:0">League tiers & thresholds</h3>${tiers}</div><div class="box"><h3 style="margin-top:0">Monthly rewards</h3>${Object.entries(d.rewards || {}).map(([name, r]) => `<div class="inventoryitem"><span><b>${esc(name)}</b><div class="muted">${Object.entries(r.packs || {}).map(([n, v]) => `${v}x ${n}`).join(', ') || 'No packs'}</div></span><b>${Number(r.credits || 0).toLocaleString()} SC</b></div>`).join('')}<div class="inventoryitem"><span><b>Monthly highest Elo bonus</b><div class="muted">${Object.entries(d.mvp_reward?.packs || {}).map(([n, v]) => `${v}x ${n}`).join(', ')}</div></span><b>${Number(d.mvp_reward?.credits || 0).toLocaleString()} SC</b></div></div></div>`;
            $('#leagueSearch').onkeydown = e => { if (e.key === 'Enter') leaguesPage() };
        }
        function setLeagueElo(uid, current) { const value = prompt('Set this player’s Elo rating (changes are staged):', String(current)); if (value === null) return; const elo = Number(value); if (!Number.isSafeInteger(elo) || elo < 0 || elo > 100000000) return toast('Enter a whole number from 0 to 100,000,000.', true); api(`/api/players/${uid}/profile`, { method: 'PUT', body: { elo_rating: elo } }).then(() => { toast('Elo change staged'); leaguesPage() }).catch(e => toast(e.message, true)) }
        async function players() { let q = $('#playerSearch')?.value || ''; let d = await api('/api/players?q=' + encodeURIComponent(q)); $('#content').innerHTML = `<div class="sectionhead"><div><h2>Player records</h2><div class="hint">Search by Discord user ID or any partial/full unique card Dex ID. Card-ID searches scan every owned card, including older inventory entries.</div></div><div class="toolbar"><input class="search" id="playerSearch" type="search" placeholder="Discord user ID or card Dex ID…" value="${esc(q)}"><button class="primary" onclick="players()">Search</button><button type="button" onclick="clearPlayerSearch()">Clear</button></div></div><div class="box tablewrap"><table><thead><tr><th>Discord user</th><th>Matching card IDs</th><th>Total TSDEXes</th><th>Scout credits</th><th>Owned packs</th><th>Actions</th></tr></thead><tbody>${d.items.map(x => { const matches = x.dex_matches || []; const matchedCards = matches.length ? matches.map(m => `<div style="margin:3px 0"><b>${esc(m.name || 'Unknown card')}</b><div class="muted">${esc(m.dex_id)}${m.special_event ? ' · ' + esc(m.special_event) : ''}</div></div>`).join('') : (q ? 'Matched Discord user ID' : '—'); return `<tr><td><b>${esc(x.label)}</b><div class="muted">${esc(x.id)}</div></td><td>${matchedCards}${x.dex_match_count > matches.length ? `<div class="muted">+${x.dex_match_count - matches.length} more matches</div>` : ''}</td><td>${Number(x.dex_count).toLocaleString()}</td><td>${Number(x.credits || 0).toLocaleString()}</td><td>${Number(x.pack_count || 0).toLocaleString()}</td><td><button onclick="viewPlayer('${x.id}')">Manage inventory</button></td></tr>` }).join('') || '<tr><td colspan="6" class="empty">No players or owned card IDs matched that search.</td></tr>'}</tbody></table></div>`; $('#playerSearch').onkeydown = e => { if (e.key === 'Enter') players() } }
        function clearPlayerSearch() { const input = $('#playerSearch'); if (input) { input.value = ''; players() } }
        async function viewPlayer(uid) { try { let d = await api('/api/players/' + uid); selectedPlayer = d; let p = d.profile; $('#content').innerHTML = `<div class="sectionhead"><div><h2>${esc(d.label)}</h2><div class="hint">Discord ID: ${uid} · ${p.dexes.length} TSDEX instances · ${p.total_dexes} total</div></div><button onclick="players()">← Back to players</button></div><div class="cards">${stat('Scout credits', p.scout_credits)}${stat('TSDEXes', p.total_dexes)}${stat('Unique pack types', Object.keys(p.packs || {}).length)}${stat('Pass XP', p.pass_xp || 0)}</div><div class="playergrid"><div class="box"><h3 style="margin-top:0">Economy & packs</h3><div class="field"><label>Scout credits</label><div class="toolbar"><input id="creditsValue" type="number" value="${Number(p.scout_credits || 0)}"><button class="primary" onclick="changeCredits('${uid}','set')">Set</button><button onclick="changeCredits('${uid}','add')">Add</button><button onclick="changeCredits('${uid}','remove')">Remove</button></div></div><hr style="border-color:var(--line);margin:18px 0"><div class="field"><label>Pack</label><select id="packSelect">${d.pack_names.map(n => `<option>${esc(n)}</option>`).join('')}</select><label>Quantity</label><input id="packQty" type="number" min="1" value="1"><div class="toolbar"><button class="primary" onclick="changePack('${uid}','add')">Give packs</button><button class="danger" onclick="changePack('${uid}','remove')">Remove packs</button></div></div><h4>Owned packs</h4>${Object.entries(p.packs || {}).map(([n, q]) => `<div class="inventoryitem"><span>${esc(n)}</span><b>${Number(q)}</b></div>`).join('') || '<div class="muted">No packs owned.</div>'}</div><div class="box"><h3 style="margin-top:0">Give TSDEXes</h3><div class="field"><label>TSDEX</label><select id="giveDex">${d.dex_names.map(n => `<option>${esc(n)}</option>`).join('')}</select><label>Quantity</label><input id="giveDexQty" type="number" min="1" max="500" value="1"><label>Evolution level</label><select id="giveEvo"><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></select><label>Special event (optional)</label><input id="giveSpecial" placeholder="Christmas"><button class="primary" onclick="giveDex('${uid}')">Give TSDEX</button></div></div></div><div class="box" style="margin-top:14px"><div class="sectionhead"><div><h3 style="margin:0">Player progression & stats</h3><div class="hint">Manage pass progress, league stats and player preferences.</div></div><button class="primary" onclick="editPlayerProfile('${uid}')">Edit player profile</button></div><div class="toolbar"><span class="pill">Elo: ${Number(p.elo_rating || 0).toLocaleString()} · ${esc(p.league_tier || 'Sunday League')}</span><span class="pill">Ranked: ${Number(p.ranked_matches_played || 0)}</span><span class="pill">W/D/L: ${Number(p.ranked_matches_won || 0)}/${Number(p.ranked_matches_drawn || 0)}/${Number(p.ranked_matches_lost || 0)}</span><span class="pill">Pass XP: ${Number(p.pass_xp || 0)}</span><span class="pill">Daily streak: ${Number(p.daily_streak || 0)}</span><span class="pill">Silver claimed: ${Number(p.silver_level_claimed || 0)}/5</span><span class="pill">Gold claimed: ${Number(p.gold_level_claimed || 0)}/5</span><span class="pill">Gold pass: ${p.has_gold_pass ? 'Active' : 'Inactive'}</span></div></div><div class="box" style="margin-top:14px"><div class="sectionhead"><div><h3 style="margin:0">Owned TSDEXes</h3><div class="hint">Showing the newest 500 instances.</div></div></div>${p.dexes.map(x => `<div class="inventoryitem"><div><b>${esc(x.name)}</b><div class="muted">ID: ${esc(x.dex_id)} · EVO ${esc(x.evo_lvl ?? 0)} ${x.special_event ? '· ' + esc(x.special_event) : ''}</div></div><div class="actions"><button onclick="editOwnedDex('${uid}','${esc(x.dex_id)}',${Number(x.evo_lvl || 0)},'${esc(x.special_event || '').replace(/'/g, "\\'")}')">Edit</button><button class="danger" onclick="removeDex('${uid}','${esc(x.dex_id)}')">Remove</button></div></div>`).join('') || '<div class="empty">No TSDEXes in inventory.</div>'}</div>` } catch (e) { toast(e.message, true) } }
        async function changeCredits(uid, mode) { let amount = Number($('#creditsValue').value); if (!Number.isSafeInteger(amount) || amount < 0) return toast('Enter a valid non-negative integer', true); try { await api(`/api/players/${uid}/credits`, { method: 'POST', body: { mode, amount } }); toast('Credits updated'); viewPlayer(uid) } catch (e) { toast(e.message, true) } } async function changePack(uid, mode) { let pack = $('#packSelect').value, quantity = Number($('#packQty').value); if (!Number.isSafeInteger(quantity) || quantity < 1) return toast('Enter a valid quantity', true); try { await api(`/api/players/${uid}/packs`, { method: 'POST', body: { mode, pack, quantity } }); toast('Pack inventory updated'); viewPlayer(uid) } catch (e) { toast(e.message, true) } } async function giveDex(uid) { let body = { name: $('#giveDex').value, quantity: Number($('#giveDexQty').value), evo_lvl: Number($('#giveEvo').value), special_event: $('#giveSpecial').value.trim() || null }; try { await api(`/api/players/${uid}/dexes`, { method: 'POST', body }); toast('TSDEX added to inventory'); viewPlayer(uid) } catch (e) { toast(e.message, true) } } async function removeDex(uid, id) { if (!confirm('Remove this TSDEX instance from the player? It will also be removed from their active team.')) return; try { await api(`/api/players/${uid}/dexes/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('TSDEX removed'); viewPlayer(uid) } catch (e) { toast(e.message, true) } } function editPlayerProfile(uid) {
            const p = selectedPlayer?.profile || {}; $('#modalTitle').textContent = 'Edit player profile'; $('#modalHint').textContent = 'Manage progression and statistics without changing their card inventory.'; $('#formFields').innerHTML =
                field('pass_xp', 'Season pass XP', p.pass_xp ?? 0, 'number', { min: 0, step: 1 }) +
                field('silver_level_claimed', 'Silver rewards claimed through level', p.silver_level_claimed ?? 0, 'number', { min: 0, max: 5, step: 1 }) +
                field('gold_level_claimed', 'Gold rewards claimed through level', p.gold_level_claimed ?? 0, 'number', { min: 0, max: 5, step: 1 }) +
                field('elo_rating', 'Elo rating', p.elo_rating ?? 100, 'number', { min: 0, max: 100000000, step: 1 }) +
                field('ranked_matches_played', 'Ranked matches played', p.ranked_matches_played ?? 0, 'number', { min: 0, step: 1 }) +
                field('ranked_matches_won', 'Ranked wins', p.ranked_matches_won ?? 0, 'number', { min: 0, step: 1 }) +
                field('ranked_matches_drawn', 'Ranked draws', p.ranked_matches_drawn ?? 0, 'number', { min: 0, step: 1 }) +
                field('ranked_matches_lost', 'Ranked losses', p.ranked_matches_lost ?? 0, 'number', { min: 0, step: 1 }) +
                field('matches_played', 'Matches played', p.matches_played ?? 0, 'number', { min: 0, step: 1 }) +
                field('matches_won', 'Matches won', p.matches_won ?? 0, 'number', { min: 0, step: 1 }) +
                field('goals_for', 'Goals scored', p.goals_for ?? 0, 'number', { min: 0, step: 1 }) +
                field('goals_against', 'Goals conceded', p.goals_against ?? 0, 'number', { min: 0, step: 1 }) +
                field('wins', 'Wins', p.wins ?? 0, 'number', { min: 0, step: 1 }) +
                field('draws', 'Draws', p.draws ?? 0, 'number', { min: 0, step: 1 }) +
                field('losses', 'Losses', p.losses ?? 0, 'number', { min: 0, step: 1 }) +
                field('daily_streak', 'Daily streak', p.daily_streak ?? 0, 'number', { min: 0, step: 1 }) +
                field('weekly_streak', 'Weekly streak', p.weekly_streak ?? 0, 'number', { min: 0, step: 1 }) +
                field('ts_daily_streak', 'TS daily streak', p.ts_daily_streak ?? 0, 'number', { min: 0, step: 1 }) +
                field('ts_weekly_streak', 'TS weekly streak', p.ts_weekly_streak ?? 0, 'number', { min: 0, step: 1 }) +
                field('news_opt', 'News preference', p.news_opt || 'in', 'select', { options: [{ value: 'in', label: 'Subscribed' }, { value: 'out', label: 'Unsubscribed' }] }) +
                field('formation', 'Formation', p.formation || '', 'text', { help: 'Leave blank to clear the saved formation.' }) +
                checkField('has_gold_pass', 'Gold pass active', !!p.has_gold_pass);
            editorContext = { url: `/api/players/${uid}/profile`, method: 'PUT' };
            $('#editorForm').onsubmit = async e => { e.preventDefault(); const keys = ['pass_xp', 'silver_level_claimed', 'gold_level_claimed', 'elo_rating', 'ranked_matches_played', 'ranked_matches_won', 'ranked_matches_drawn', 'ranked_matches_lost', 'matches_played', 'matches_won', 'goals_for', 'goals_against', 'wins', 'draws', 'losses', 'daily_streak', 'weekly_streak', 'ts_daily_streak', 'ts_weekly_streak']; const body = {}; for (const k of keys) body[k] = Number(getVal(k)); body.news_opt = getVal('news_opt'); body.formation = getVal('formation'); body.has_gold_pass = $('#f_has_gold_pass').checked; try { await api(editorContext.url, { method: 'PUT', body }); closeModal(); toast('Player profile updated'); viewPlayer(uid) } catch (err) { toast(err.message, true) } }; $('#modalback').style.display = 'flex'
        }
        async function editOwnedDex(uid, id, evo, special) { editorContext = { url: `/api/players/${uid}/dexes/${encodeURIComponent(id)}`, method: 'PUT', base: {} }; formKind = 'owned'; $('#modalTitle').textContent = 'Edit owned TSDEX'; $('#modalHint').textContent = 'Change the evolution level and special event for this copy.'; $('#formFields').innerHTML = field('evo_lvl', 'Evolution level', evo, 'select', { options: [{ value: 0, label: 'Base' }, { value: 1, label: 'Level 1' }, { value: 2, label: 'Level 2' }, { value: 3, label: 'Level 3' }] }) + field('special_event', 'Special event', special || '', 'text', { help: 'Leave blank for no special event.' }); const original = submitEditor; $('#editorForm').onsubmit = (e) => { e.preventDefault(); (async () => { try { await api(editorContext.url, { method: 'PUT', body: { evo_lvl: Number(getVal('evo_lvl')), special_event: getVal('special_event').trim() || null } }); closeModal(); toast('Owned TSDEX updated'); viewPlayer(uid) } catch (err) { toast(err.message, true) } })() }; $('#modalback').style.display = 'flex' }
        async function userLogs() { const q = $('#userLogSearch')?.value || ''; let d = await api('/api/user-logs' + (q ? '?user_id=' + encodeURIComponent(q) : '')); $('#content').innerHTML = `<div class="sectionhead"><div><h2>Player activity</h2><div class="hint">Logs activity involving TS DEX itself: its slash/prefix commands, buttons, selects, modals, catches, pack actions and relevant inventory changes. Ordinary chat, unrelated server activity, reactions and joins/leaves are not logged. Use a Discord ID to filter.</div></div><div class="toolbar"><input id="userLogSearch" class="search" placeholder="Discord user ID (optional)" value="${esc(q)}"><button class="primary" onclick="userLogs()">Search</button></div></div><div class="box tablewrap"><table><thead><tr><th>Time (UTC)</th><th>Player ID</th><th>Activity</th><th>Details</th><th>Server</th><th>Channel</th></tr></thead><tbody>${d.items.slice().reverse().map(x => `<tr><td>${esc(x.timestamp)}</td><td><a href="#" onclick="viewPlayer('${esc(x.user_id)}');return false">${esc(x.user_id)}</a></td><td><b>${esc(x.action)}</b><div class="muted">${esc(x.source || '')}</div></td><td>${esc(x.details || '')}</td><td>${esc(x.guild_id || '—')}</td><td>${esc(x.channel_id || '—')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No player activity found.</td></tr>'}</tbody></table></div>`; $('#userLogSearch').onkeydown = e => { if (e.key === 'Enter') userLogs() } }
        let showAllUnobtainables = false;
        let showAllBlacklisted = false;
        let unobtainableSearch = '';
        let blacklistSearch = '';
        let settingsData = null;
        function toggleSettingsList(which, expanded) {
            if (which === 'unobtainable') showAllUnobtainables = expanded;
            if (which === 'blacklist') showAllBlacklisted = expanded;
            renderSettingsLists();
        }
        function renderSettingsLists() {
            if (!settingsData) return;
            const unobtainable = Array.isArray(settingsData.unobtainable) ? settingsData.unobtainable : [];
            const blacklisted = Array.isArray(settingsData.blacklisted) ? settingsData.blacklisted : [];
            const uq = unobtainableSearch.trim().toLowerCase();
            const bq = blacklistSearch.trim().toLowerCase();
            const filteredUnobtainable = unobtainable.filter(name => String(name).toLowerCase().includes(uq));
            const filteredBlacklisted = blacklisted.filter(id => String(id).toLowerCase().includes(bq));
            const shownUnobtainable = (showAllUnobtainables || uq) ? filteredUnobtainable : filteredUnobtainable.slice(0, 5);
            const shownBlacklisted = (showAllBlacklisted || bq) ? filteredBlacklisted : filteredBlacklisted.slice(0, 5);
            $('#unobtainableCount').textContent = uq ? `${filteredUnobtainable.length} match${filteredUnobtainable.length === 1 ? '' : 'es'}` : `${unobtainable.length} total`;
            $('#blacklistCount').textContent = bq ? `${filteredBlacklisted.length} match${filteredBlacklisted.length === 1 ? '' : 'es'}` : `${blacklisted.length} total`;
            $('#unobtainableResults').innerHTML = shownUnobtainable.map(name => `<div class="inventoryitem"><span>${esc(name)}</span><button onclick="changeUnobtainable('remove',${jsAttr(name)})">Make obtainable</button></div>`).join('') || `<div class="muted list-empty">${uq ? 'No TSDEXes match that search.' : 'No unobtainable TSDEXes.'}</div>`;
            $('#blacklistResults').innerHTML = shownBlacklisted.map(id => `<div class="inventoryitem"><span class="id-value">${esc(id)}</span><button onclick="changeBlacklist('remove',${jsAttr(id)})">Unblacklist</button></div>`).join('') || `<div class="muted list-empty">${bq ? 'No blacklisted users match that search.' : 'No blacklisted users.'}</div>`;
            $('#unobtainableToggle').innerHTML = !uq && filteredUnobtainable.length > 5 ? (showAllUnobtainables ? `<button class="ghost" onclick="toggleSettingsList('unobtainable',false)">Show less</button>` : `<button class="ghost" onclick="toggleSettingsList('unobtainable',true)">Show all ${filteredUnobtainable.length} TSDEXes (${filteredUnobtainable.length - 5} more)</button>`) : '';
            $('#blacklistToggle').innerHTML = !bq && filteredBlacklisted.length > 5 ? (showAllBlacklisted ? `<button class="ghost" onclick="toggleSettingsList('blacklist',false)">Show less</button>` : `<button class="ghost" onclick="toggleSettingsList('blacklist',true)">Show all ${filteredBlacklisted.length} users (${filteredBlacklisted.length - 5} more)</button>`) : '';
        }
        async function settingsPage() {
            let d = await api('/api/settings');
            settingsData = d;
            $('#content').innerHTML = `
 <div class="sectionhead"><div><h2>Bot settings</h2><div class="hint">Manage live bot configuration without editing Python or JSON.</div></div></div>
 <div class="summarygrid">
  <div class="smallstat"><span class="muted">TSDEX catalogue</span><strong>${d.dex_count ?? d.dex_names.length}</strong></div>
  <div class="smallstat"><span class="muted">Configured packs</span><strong>${d.pack_count ?? '—'}</strong></div>
  <div class="smallstat"><span class="muted">Active SBC configs</span><strong>${d.sbc_count ?? '—'}</strong></div>
 </div>
 <div class="notice" style="margin-top:14px">Availability changes affect future drops and pack pools. They do not remove copies players already own.</div>
 <div class="playergrid" style="margin-top:14px">
  <div class="box settings-list-card"><div class="actionbar" style="justify-content:space-between"><h3>Unobtainable TSDEXes</h3><span class="pill" id="unobtainableCount">${d.unobtainable_count ?? d.unobtainable.length} total</span></div>
   <div class="formhelp">The list starts collapsed to five entries. Search to find any TSDEX or expand the full list.</div>
   <input id="unobtainableSearch" class="list-search" type="search" placeholder="Search unobtainable TSDEXes…" value="${esc(unobtainableSearch)}" autocomplete="off">
   <div class="field" style="margin-top:12px"><label>Choose a TSDEX</label><select id="unobDex">${d.dex_names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select><button class="primary" onclick="changeUnobtainable('add')">Mark unobtainable</button></div>
   <div class="compact-results" id="unobtainableResults"></div><div class="list-toggle" id="unobtainableToggle"></div>
  </div>
  <div class="box settings-list-card"><div class="actionbar" style="justify-content:space-between"><h3>Player moderation</h3><span class="pill" id="blacklistCount">${d.blacklisted.length} total</span></div>
   <div class="formhelp">Blacklisted players are blocked by bot features that check blacklist status. The list starts collapsed to five entries.</div>
   <div class="field" style="margin-top:12px"><label>Discord user ID</label><input id="blacklistId" inputmode="numeric" placeholder="123456789012345678"><button class="danger" onclick="changeBlacklist('add')">Blacklist user</button></div>
   <input id="blacklistSearch" class="list-search" type="search" placeholder="Search blacklisted Discord IDs…" value="${esc(blacklistSearch)}" autocomplete="off">
   <div class="compact-results" id="blacklistResults"></div><div class="list-toggle" id="blacklistToggle"></div>
  </div>
 </div>
 <div class="box" style="margin-top:14px"><h3>Gameplay settings</h3><div class="hint">Changes are queued as drafts and only applied after Release changes is clicked.</div><div class="fieldgrid" style="margin-top:12px"><div class="field"><label for="dailyCooldown">Daily claim cooldown (hours)</label><input id="dailyCooldown" type="number" min="1" max="168" step="1" value="${d.daily_cooldown_hours ?? 24}"></div><div class="field"><label for="weeklyCooldown">Weekly claim cooldown (days)</label><input id="weeklyCooldown" type="number" min="1" max="30" step="1" value="${d.weekly_cooldown_days ?? 7}"></div></div><button class="primary" style="margin-top:12px" onclick="saveGameplaySettings()">Save gameplay settings</button></div>
 <div class="box" style="margin-top:14px"><h3>Managed content</h3><div class="hint">These are edited in their own managers, with forms and modals:</div><div class="toolbar" style="margin-top:12px"><button onclick="setPage('dexes')">Manage TSDEXes</button><button onclick="setPage('templates')">Manage templates</button><button onclick="setPage('packs')">Manage packs</button><button onclick="setPage('sbcs')">Manage SBCs</button><button onclick="setPage('access')">Manage authorized users</button></div></div>`;
            $('#unobtainableSearch').addEventListener('input', e => { unobtainableSearch = e.target.value; renderSettingsLists() });
            $('#blacklistSearch').addEventListener('input', e => { blacklistSearch = e.target.value; renderSettingsLists() });
            renderSettingsLists();
        }

        async function saveGameplaySettings() { try { await api('/api/settings/gameplay', { method: 'POST', body: { daily_cooldown_hours: Number($('#dailyCooldown').value), weekly_cooldown_days: Number($('#weeklyCooldown').value) } }); toast('Gameplay settings saved'); settingsPage() } catch (e) { toast(e.message, true) } }
        async function changeUnobtainable(mode, name) { try { await api('/api/settings/unobtainable', { method: 'POST', body: { mode, name: name || $('#unobDex').value } }); toast('Card availability updated'); settingsPage() } catch (e) { toast(e.message, true) } }
        async function changeBlacklist(mode, id) { try { await api('/api/settings/blacklist', { method: 'POST', body: { mode, user_id: id || $('#blacklistId').value.trim() } }); toast('Blacklist updated'); settingsPage() } catch (e) { toast(e.message, true) } }
        async function accessPage() { const d = await api('/api/access'); const make = (rows, role) => rows.map(x => `<div class="inventoryitem"><span><b>${esc(x.id)}</b><span class="muted"> · ${esc(x.source)}</span></span>${String(x.id) === String(d.owner_id) ? '<span class="tag">Protected owner</span>' : `<button class="danger" onclick="unauthorizeUser('${role}','${esc(x.id)}')">Revoke access</button>`}</div>`).join('') || '<div class="muted">No users added.</div>'; const revoked = (d.revoked || []).map(x => `<div class="inventoryitem"><span><b>${esc(x.id)}</b><span class="muted"> · Previously ${x.role === 'partial' ? 'limited moderator' : 'full administrator'}</span></span><button class="primary" onclick="updateAccess('restore','${esc(x.role)}','${esc(x.id)}')">Restore access</button></div>`).join('') || '<div class="muted">No revoked users.</div>'; $('#content').innerHTML = `<div class="sectionhead"><div><h2>Admin access</h2><div class="hint">Revoke access from built-in or panel-added admins and moderators. Access changes are staged with the rest of the admin edits and take effect only after Release changes. Only the bot owner is protected.</div></div></div><div class="box"><h3>Add an authorized user</h3><div class="toolbar"><input id="accessUserId" inputmode="numeric" placeholder="Discord user ID"><select id="accessRole"><option value="admin">Full administrator</option><option value="partial">Limited moderator</option></select><button class="primary" onclick="updateAccess('add')">Add access</button></div><div class="hint">Full admins manage everything and can manage access. Limited moderators have restricted access. Changes are saved under /data/system/panel_access.json.</div></div><div class="playergrid" style="margin-top:14px"><div class="box"><h3>Full administrators</h3>${make(d.admins, 'admin')}</div><div class="box"><h3>Limited moderators</h3>${make(d.partial, 'partial')}</div><div class="box"><h3>Revoked access</h3>${revoked}</div></div>` }
        async function updateAccess(action, role, id) { try { await api('/api/access', { method: 'POST', body: { action, role: role || $('#accessRole').value, user_id: id || $('#accessUserId').value.trim() } }); toast(action === 'remove' ? 'User access revoked' : action === 'restore' ? 'User access restored' : 'Admin access updated'); accessPage() } catch (e) { toast(e.message, true) } }
        async function unauthorizeUser(role, id) { if (!confirm('Revoke this user’s TS DEX admin and moderator access, including bot admin commands?')) return; await updateAccess('remove', role, id) }
        async function audit() { let d = await api('/api/audit'); $('#content').innerHTML = `<div class="sectionhead"><div><h2>Admin activity</h2><div class="hint">Most recent 200 actions, including admin-panel changes and Discord admin command usage. The log is stored in data/logs/admin_activity.json.</div></div></div><div class="box tablewrap"><table><thead><tr><th>Time (UTC)</th><th>Admin ID</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>${d.items.slice().reverse().map(x => `<tr><td>${esc(x.timestamp)}</td><td>${esc(x.admin_id)}</td><td>${esc(x.action)}</td><td>${esc(x.target)}</td><td><code>${esc(JSON.stringify(x.details || {}))}</code></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No admin actions yet.</td></tr>'}</tbody></table></div>` }
        (async () => { try { let d = await api('/api/me'); me = d; csrf = d.csrf; $('#whoText').textContent = d.username + ' · ' + d.role; $('#roleLabel').textContent = d.role === 'admin' ? 'Full administrator' : 'Limited administrator'; if (me.role !== 'admin') { const redeemNav = document.querySelector('[data-page="redeemCodes"]'); if (redeemNav) redeemNav.remove(); const passNav = document.querySelector('[data-page="seasonPass"]'); if (passNav) passNav.remove(); } await refreshChangeDock(); await dashboard() } catch (e) { location.href = '/login' } })();
