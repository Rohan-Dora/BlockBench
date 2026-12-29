// Item Builder: paste JSON -> 3D weapon/tool model, hold preview, .mcaddon export
import {buildModelFromSpec, parseSpecText, readClipboardText} from './ai_builder';
import {paintModel, paintIcon} from './item_painter';
import {ModelLoader} from './model_loader';

const BINDING = 'q.item_slot_to_bone_name(c.item_slot)';
const HOLD = {
	first: {rotation: [66, 60, -60], position: [3, 22, 4]},
	third: {rotation: [90, 0, 0], position: [0.5, 21.5, -0.5]}
};
const STATS = {
	sword: [7, 500], dagger: [5, 300], spear: [6, 400], hammer: [9, 700], staff: [3, 300],
	axe: [6, 500], pickaxe: [4, 500], shovel: [3, 500], hoe: [2, 500]
};
const DIGS = {pickaxe: ['stone', 'metal'], axe: ['wood'], shovel: ['dirt', 'sand'], hoe: ['plant']};

// Cube centred on X; y and z give the start corner, h = height, d = depth, w = width
function c(name, y, z, h, d, paint, w = 2) {
	return {name, from: [-w / 2, y, z], to: [w / 2, y + h, z + d], paint};
}
// Grip is always around y = 1 so one hold preset works for every template
export function templateCubes(kind, col = {}) {
	const m = col.main || '#4fd6e0', h = col.handle || '#6b4423', a = col.accent || '#d4a017', g = col.gem || '#e0245e';
	const stick = len => [c('grip', -2, -1, 6, 2, h), c('shaft', 4, -1, len, 2, h), c('pommel', -4, -1.5, 2, 3, a, 3), c('wrap', 0, -1.5, 1, 3, a, 3)];
	const blade = len => [
		c('grip', -1, -1, 5, 2, h), c('pommel', -3, -1.5, 2, 3, a, 3), c('gem', -2, -0.5, 1, 1, g, 4),
		c('guard', 4, -4, 2, 8, a, 3), c('guard_tip_front', 5, -5, 2, 1, a), c('guard_tip_back', 5, 4, 2, 1, a),
		c('blade', 6, -2, len, 4, m, 1), c('ridge', 6, -0.5, len - 2, 1, a, 2),
		c('tip', 6 + len, -1, 2, 2, m, 1), c('point', 8 + len, -0.5, 1, 1, m, 1)
	];
	const T = {
		sword: () => blade(14),
		dagger: () => blade(7),
		spear: () => [...stick(18), c('collar', 22, -1.5, 2, 3, a, 3), c('head', 24, -2, 4, 4, m, 1), c('tip', 28, -1, 3, 2, m, 1)],
		axe: () => [...stick(14), c('socket', 13, -2, 5, 4, a, 3), c('neck', 14, -5, 3, 3, m, 1), c('edge', 11, -7, 9, 2, m, 1), c('back', 14, 2, 3, 2, m)],
		pickaxe: () => [...stick(14), c('socket', 16, -2, 4, 4, a, 3), c('arm_front', 17, -7, 2, 5, m), c('arm_back', 17, 2, 2, 5, m), c('tip_front', 15, -9, 3, 2, m, 1), c('tip_back', 15, 7, 3, 2, m, 1)],
		shovel: () => [...stick(12), c('collar', 15, -1.5, 2, 3, a, 3), c('scoop', 17, -3, 6, 6, m, 1), c('scoop_tip', 23, -2, 2, 4, m, 1)],
		hoe: () => [...stick(14), c('socket', 15, -1.5, 3, 3, a, 3), c('neck', 16, -6, 2, 5, m), c('edge', 13, -6, 3, 1, m)],
		hammer: () => [...stick(12), c('head', 14, -5, 7, 10, m, 6), c('band', 16, -5.5, 3, 11, a, 7), c('gem', 17, -1, 1, 2, g, 8)],
		staff: () => [...stick(20), c('claw_front', 23, -3, 5, 1, a), c('claw_back', 23, 2, 5, 1, a), c('base', 23, -2, 1, 4, a, 3), c('orb', 25, -2, 4, 4, g, 4)]
	};
	return T[kind] ? T[kind]() : null;
}

export function normalizeItems(data) {
	const list = Array.isArray(data) ? data : data.items || [data];
	const namespace = data.namespace || 'custom';
	return list.map((it, i) => {
		const clean = s => String(s).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
		const id = clean(it.id || `item_${i + 1}`);
		const kind = it.kind || 'sword';
		const cubes = it.cubes || templateCubes(kind, it.colors);
		if (!cubes) throw new Error(`Unknown kind "${kind}". Use: ${Object.keys(STATS).join(', ')} or give "cubes"`);
		const root = {name: 'root_item', pivot: [0, 0, 0], cubes: cubes.concat(it.extra_cubes || [])};
		return {
			...it, id, kind, namespace: clean(it.namespace || namespace),
			name: it.name || id.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
			spec: {name: id, bones: [root]}
		};
	});
}

// Screen "down" for the first person hold bone, as a Blockbench position keyframe
const DOWN = [0.64, 0.6, 0.48];
const drop = n => DOWN.map(v => Math.round(v * n * 100) / 100);
const keys = list => Object.fromEntries(list.map(([t, v]) => [t.toFixed(2), v]));
// Equip is on unless "equip": false. Use (cast) only when the item has "use"
const equipOf = item => item.equip !== false && {time: 0.35, drop: 14, ...item.equip};
const useOf = item => item.use && {duration: 1.2, animation: 'bow', slowdown: 0.35, ...item.use};

export function extraAnimations(item) {
	const animations = {};
	const equip = equipOf(item), use = useOf(item);
	if (equip) {
		const t = equip.time;
		// rises from below, goes a bit too high, settles
		animations[`animation.${item.id}.equip_first`] = {loop: 'hold_on_last_frame', animation_length: t, bones: {root_item: {
			position: keys([[0, drop(equip.drop)], [t * 0.7, drop(-1.2)], [t, [0, 0, 0]]])
		}}};
	}
	if (use) {
		const d = use.duration;
		// raise, charge with a growing shake, then push forward
		animations[`animation.${item.id}.use_first`] = {loop: 'hold_on_last_frame', animation_length: d, bones: {root_item: {
			position: keys([[0, [0, 0, 0]], [d * 0.2, drop(-3)], [d * 0.8, drop(-3.5)], [d * 0.9, drop(-1)], [d, [0, 0, 0]]]),
			rotation: keys([[0, [0, 0, 0]], [d * 0.2, [-10, 0, 0]], [d * 0.35, [-10, 0, 4]], [d * 0.5, [-10, 0, -5]],
				[d * 0.65, [-12, 0, 6]], [d * 0.8, [-14, 0, -7]], [d * 0.9, [18, 0, 0]], [d, [0, 0, 0]]])
		}}};
		animations[`animation.${item.id}.use_third`] = {loop: 'hold_on_last_frame', animation_length: d, bones: {root_item: {
			rotation: keys([[0, [0, 0, 0]], [d * 0.25, [-35, 0, 0]], [d * 0.5, [-35, 0, 8]], [d * 0.75, [-35, 0, -8]], [d * 0.9, [20, 0, 0]], [d, [0, 0, 0]]])
		}}};
	}
	return animations;
}

// Restarts the cast from frame 0 every time the player starts using the item
function useController(item) {
	const using = 'q.main_hand_item_use_duration > 0.0';
	return {format_version: '1.10.0', animation_controllers: {[`controller.animation.${item.id}.use`]: {
		initial_state: 'default',
		states: {
			default: {transitions: [{using}]},
			using: {
				animations: [{use_first: 'c.is_first_person'}, {use_third: '!c.is_first_person'}],
				blend_transition: 0.1,
				transitions: [{default: `!(${using})`}]
			}
		}
	}}};
}

export function holdAnimations(item) {
	const animations = {};
	for (let [key, view] of [['first', 'first_person_hold'], ['third', 'third_person_hold']]) {
		const bone = {...HOLD[key], ...(item.hold && item.hold[key])};
		animations[`animation.${item.id}.${view}`] = {loop: true, bones: {root_item: bone}};
	}
	Object.assign(animations, extraAnimations(item));
	return {format_version: '1.8.0', animations};
}

// Opens the item as a Bedrock project with binding and hold animations
function openItem(item) {
	const {model} = buildModelFromSpec(item.spec);
	paintModel(model, item.spec.bones[0].cubes, item);
	item.png = model.textures[0].source.split(',')[1];
	Codecs.project.load(model, {path: item.id + '.bbmodel', no_file: true});
	Formats.bedrock.convertTo();
	Project.geometry_name = item.id;
	Group.all.find(g => g.name == 'root_item').bedrock_binding = BINDING;
	AnimationCodec.codecs.bedrock.loadFile({path: '', json: holdAnimations(item)});
}

// action: 'equip' or 'use' plays on top of the hold pose
function preview(item, view, action) {
	openItem(item);
	Modes.options.animate.select();
	const select = BarItems.bedrock_animation_mode;
	select.set('attachable_' + view);
	select.onChange.call(select);
	const anim = Animation.all.find(a => a.name.endsWith(`${view}_person_hold`));
	if (anim) anim.select();
	const extra = action && Animation.all.find(a => a.name.endsWith(`.${action}_${view}`));
	if (extra) {
		extra.select();
		if (anim) anim.playing = true;
		Timeline.setTime(0);
		Timeline.start();
	} else if (action) {
		Blockbench.showQuickMessage(`This item has no "${action}" animation`, 3000);
	}
	Animator.preview();
}

const J = o => JSON.stringify(o, null, 2);
const uuid = () => crypto.randomUUID();

function behaviorItem(item) {
	const [damage, durability] = STATS[item.kind] || STATS.sword;
	const components = {
		'minecraft:icon': item.id,
		'minecraft:display_name': {value: item.name},
		'minecraft:max_stack_size': 1,
		'minecraft:hand_equipped': true,
		'minecraft:damage': item.damage ?? damage,
		'minecraft:durability': {max_durability: item.durability ?? durability}
	};
	if (DIGS[item.kind]) {
		components['minecraft:digger'] = {destroy_speeds: DIGS[item.kind].map(tag => (
			{speed: item.speed || 8, block: {tags: `query.any_tag('${tag}')`}}
		))};
	}
	const use = useOf(item);
	if (use) {
		components['minecraft:use_modifiers'] = {use_duration: use.duration, movement_modifier: use.slowdown};
		components['minecraft:use_animation'] = use.animation;
	}
	return {format_version: '1.20.50', 'minecraft:item': {
		description: {identifier: `${item.namespace}:${item.id}`, menu_category: {category: 'equipment'}},
		components
	}};
}

function attachable(item) {
	const {id} = item;
	const animations = {first_person_hold: `animation.${id}.first_person_hold`, third_person_hold: `animation.${id}.third_person_hold`};
	const animate = [{first_person_hold: 'c.is_first_person'}, {third_person_hold: '!c.is_first_person'}];
	if (equipOf(item)) {
		animations.equip_first = `animation.${id}.equip_first`;
		animate.push({equip_first: 'c.is_first_person'});
	}
	if (useOf(item)) {
		animations.use_first = `animation.${id}.use_first`;
		animations.use_third = `animation.${id}.use_third`;
		animations.use_control = `controller.animation.${id}.use`;
		animate.push('use_control');
	}
	return {format_version: '1.10.0', 'minecraft:attachable': {description: {
		identifier: `${item.namespace}:${id}`,
		materials: {default: 'entity_alphatest', enchanted: 'entity_alphatest_glint'},
		textures: {default: `textures/models/${id}`, enchanted: 'textures/misc/enchanted_item_glint'},
		geometry: {default: `geometry.${id}`},
		animations,
		scripts: {animate},
		render_controllers: ['controller.render.item_default']
	}}};
}

function exportAddon(items) {
	const zip = new JSZip();
	const RP = zip.folder('RP'), BP = zip.folder('BP');
	const textures = {}, lang = [];
	for (let item of items) {
		openItem(item);
		const geo = Formats.bedrock.codec.compile();
		RP.file(`models/entity/${item.id}.geo.json`, typeof geo == 'string' ? geo : J(geo));
		RP.file(`textures/models/${item.id}.png`, item.png, {base64: true});
		RP.file(`textures/items/${item.id}.png`, paintIcon(item), {base64: true});
		RP.file(`animations/${item.id}.animation.json`, J(holdAnimations(item)));
		if (useOf(item)) RP.file(`animation_controllers/${item.id}.animation_controllers.json`, J(useController(item)));
		RP.file(`attachables/${item.id}.attachable.json`, J(attachable(item)));
		BP.file(`items/${item.id}.item.json`, J(behaviorItem(item)));
		textures[item.id] = {textures: `textures/items/${item.id}`};
		lang.push(`item.${item.namespace}:${item.id}=${item.name}`);
	}
	RP.file('textures/item_texture.json', J({resource_pack_name: 'addon', texture_name: 'atlas.items', texture_data: textures}));
	RP.file('texts/en_US.lang', lang.join('\n'));
	const rp_uuid = uuid();
	const manifest = (label, type, id, extra) => J({
		format_version: 2,
		header: {name: `${items[0].id} ${label}`, description: 'Made with Item Builder', uuid: id, version: [1, 0, 0], min_engine_version: [1, 20, 50]},
		modules: [{type, uuid: uuid(), version: [1, 0, 0]}],
		...extra
	});
	RP.file('manifest.json', manifest('RP', 'resources', rp_uuid));
	BP.file('manifest.json', manifest('BP', 'data', uuid(), {dependencies: [{uuid: rp_uuid, version: [1, 0, 0]}]}));
	zip.generateAsync({type: 'blob'}).then(content => Blockbench.export({
		type: 'Minecraft Addon', extensions: ['mcaddon'], name: items[0].id, content, savetype: 'zip'
	}));
}

// one JSON builds every item: models, textures, icons, hold animations and the addon
const EXAMPLE = J({namespace: 'myaddon', items: Object.keys(STATS).map(kind => (
	{id: `ruby_${kind}`, kind, colors: {main: '#e0245e', tip: '#ff9ac0', accent: '#f5c542'}}
))});
let last_text = EXAMPLE;
let selected = 0;

const AI_PROMPT = `Reply with only JSON for a Minecraft Bedrock item builder:
{"namespace": "myaddon", "items": [{"id": "frost_sword", "kind": "sword", "damage": 8, "durability": 500, "detail": 2,
"colors": {"main": "#1f6fd6", "tip": "#9ff3ff", "handle": "#6b4423", "accent": "#c9a227", "gem": "#e0245e"}}]}
kind: ${Object.keys(STATS).join(', ')}. detail: 1, 2 or 4.
Own 2D icon: "icon": {"palette": {"a": "#ff0000"}, "rows": [16 strings of 16 chars, "." = empty]}.
Own model texture: "texture": {"palette": {"a": "#ffffff"}, "blade": {"east": ["a..", ".a."], "west": ["a.."]}}. Keys are cube names, faces are north, south, east, west, up, down or all; rows repeat, "." keeps auto shading.
For a custom shape add "cubes" (or "extra_cubes"): [{"name": "blade", "from": [-0.5, 6, -2], "to": [0.5, 20, 2], "paint": "#cccccc", "material": "metal"}].
Animations: "equip": {"time": 0.35, "drop": 14} rises from below when taken in hand (on by default, false = off). "use": {"duration": 1.2, "animation": "bow", "slowdown": 0.35} adds a cast animation on long press.
Put several objects in "items" to get several items in one addon.
Y is up, the hand grips around y = 1, keep X centred, use whole number sizes. material: metal, wood, leather, gem.`;

// Loads Blockbench's Bedrock player, puts the item in its right hand and plays the hold pose
async function holdOnPlayer(item) {
	openItem(item);
	await ModelLoader.loaders.bedrock_player_model.onStart();
	Modes.options.animate.select();
	const anim = Animation.all.find(a => a.name.endsWith('third_person_hold'));
	if (anim) anim.select();
	Canvas.updateAllBones();
	Animator.preview();
}

function openItemDialog() {
	let dialog;
	const status = document.createElement('div');
	status.className = 'ai_builder_status';
	const getText = () => String(dialog.getFormResult().spec || '');
	function show(lines, type) {
		status.innerHTML = '';
		for (let text of lines) {
			const line = document.createElement('div');
			line.className = 'ai_builder_status_line ' + type;
			line.textContent = text;
			status.append(line);
		}
	}
	// Returns the items, or null after showing the problem
	function check() {
		last_text = getText();
		try {
			const items = normalizeItems(parseSpecText(last_text).spec);
			const cubes = items.reduce((n, item) => n + buildModelFromSpec(item.spec, undefined, {dry: true}).stats.cubes, 0);
			show([`\u2714 Ready: ${items.length} item(s), ${cubes} cubes`], 'ok');
			return items;
		} catch (err) {
			show(['\u2716 ' + err.message], 'error');
			return null;
		}
	}
	function setText(text) {
		dialog.setFormValues({spec: text}, false);
		return check();
	}
	function run(action) {
		const items = check();
		if (!items) return false;
		dialog.hide();
		Promise.resolve().then(() => action(items)).catch(err => {
			console.error(err);
			if (err) Blockbench.showQuickMessage(err.message, 5000);
		});
	}
	const current = items => items[selected % items.length];
	const build = items => openItem(current(items));
	function change(step) {
		const items = check();
		if (!items) return;
		selected = (selected % items.length + step + items.length) % items.length;
		show([`Item ${selected + 1}/${items.length}: ${items[selected].name}`], 'ok');
	}
	async function paste(and_build) {
		const text = await readClipboardText();
		if (!text) return Blockbench.showQuickMessage('Long-press the box and choose Paste', 3000);
		if (setText(text) && and_build) run(build);
	}
	function upload(and_build) {
		Blockbench.import({extensions: ['json', 'txt'], type: 'Item JSON', readtype: 'text'}, files => {
			if (setText(String(files[0].content)) && and_build) run(build);
		});
	}
	const row = (buttons, click) => ({type: 'buttons', buttons, click});

	dialog = new Dialog({
		id: 'item_builder',
		title: 'AI Item Builder v8',
		width: Math.min(720, window.innerWidth - 8),
		form_first: true,
		cancel_on_click_outside: false,
		lines: [status],
		form: {
			main_tools: row(['Copy AI Prompt', 'Export .mcaddon'], i => {
				if (i == 1) return run(exportAddon);
				Clipbench.setText(AI_PROMPT);
				Blockbench.showQuickMessage('AI prompt copied', 1500);
			}),
			paste_tools: row(['Paste', 'Paste & Build', 'Clear'], i => i == 2 ? setText('') : paste(i == 1)),
			upload_tools: row(['Upload JSON File', 'Upload & Build'], i => upload(i == 1)),
			spec: {type: 'textarea', label: 'Item JSON', full_width: true, value: last_text,
				height: Math.round(Math.max(130, Math.min(340, window.innerHeight * (window.innerWidth < 720 ? 0.3 : 0.42))))},
			check_tools: row(['Check', 'Copy Problems for AI'], i => {
				if (i == 0) return check();
				if (check()) return Blockbench.showQuickMessage('No problems found', 1500);
				else Clipbench.setText(`Fix this item JSON. Problem: ${status.textContent}\n\n${getText()}`);
				Blockbench.showQuickMessage('Copied', 1500);
			}),
			item_tools: row(['\u25c0 Previous Item', 'Next Item \u25b6'], i => change(i ? 1 : -1)),
			preview_tools: row(['1st Person', '3rd Person', 'Hold on Player'], i => run(items => (
				i == 2 ? holdOnPlayer(current(items)) : preview(current(items), i ? 'third' : 'first')
			))),
			action_tools: row(['Play Equip', 'Play Use (1st)', 'Play Use (3rd)'], i => run(items => (
				preview(current(items), i == 2 ? 'third' : 'first', i ? 'use' : 'equip')
			))),
		},
		buttons: ['Build', 'dialog.cancel'],
		onConfirm() {
			if (run(build) === false) return false;
		}
	});
	dialog.show();
	check();
}

BARS.defineActions(function() {
	new Action('item_builder', {
		name: 'AI Item Builder (Weapons & Tools)',
		icon: 'colorize',
		category: 'file',
		click: openItemDialog
	});
	new Action('export_item_addon', {
		name: 'Export Item Addon (.mcaddon)',
		icon: 'extension',
		category: 'file',
		click() {
			try {
				exportAddon(normalizeItems(parseSpecText(last_text).spec));
			} catch (err) {
				console.error(err);
				Blockbench.showQuickMessage(err.message, 5000);
			}
		}
	});
});
