// Item Builder: paste JSON -> 3D weapon/tool model, hold preview, .mcaddon export
import {buildModelFromSpec} from './ai_builder';
import {paintModel} from './item_painter';

const BINDING = 'q.item_slot_to_bone_name(c.item_slot)';
const HOLD = {
	first: {rotation: [66, 60, -60], position: [3, 23, 4]},
	third: {rotation: [90, 0, 0], position: [0.5, 22.5, -0.5]}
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

export function holdAnimations(item) {
	const animations = {};
	for (let [key, view] of [['first', 'first_person_hold'], ['third', 'third_person_hold']]) {
		const bone = {...HOLD[key], ...(item.hold && item.hold[key])};
		animations[`animation.${item.id}.${view}`] = {loop: true, bones: {root_item: bone}};
	}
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

function preview(item, view) {
	openItem(item);
	Modes.options.animate.select();
	const select = BarItems.bedrock_animation_mode;
	select.set('attachable_' + view);
	select.onChange.call(select);
	const anim = Animation.all.find(a => a.name.endsWith(`${view}_person_hold`));
	if (anim) anim.select();
	Animator.preview();
}

// 16x16 inventory icon drawn from the side view of the cubes, tilted like vanilla tools
function drawIcon(item) {
	const cubes = item.spec.bones[0].cubes.filter(q => q.from && q.to);
	const ys = cubes.flatMap(q => [q.from[1], q.to[1]]);
	const low = Math.min(...ys), height = Math.max(...ys) - low;
	const canvas = Object.assign(document.createElement('canvas'), {width: 16, height: 16});
	const ctx = canvas.getContext('2d');
	const scale = 20 / height;
	ctx.translate(8, 8);
	ctx.rotate(Math.PI / 4);
	for (let q of cubes) {
		ctx.fillStyle = typeof q.paint == 'string' ? q.paint : (q.paint && q.paint.default) || '#888888';
		ctx.fillRect(q.from[2] * scale * 1.3, (height / 2 - (q.to[1] - low)) * scale,
			(q.to[2] - q.from[2]) * scale * 1.3, (q.to[1] - q.from[1]) * scale);
	}
	return canvas.toDataURL().split(',')[1];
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
	return {format_version: '1.20.50', 'minecraft:item': {
		description: {identifier: `${item.namespace}:${item.id}`, menu_category: {category: 'equipment'}},
		components
	}};
}

function attachable(item) {
	const {id} = item;
	return {format_version: '1.10.0', 'minecraft:attachable': {description: {
		identifier: `${item.namespace}:${id}`,
		materials: {default: 'entity_alphatest', enchanted: 'entity_alphatest_glint'},
		textures: {default: `textures/models/${id}`, enchanted: 'textures/misc/enchanted_item_glint'},
		geometry: {default: `geometry.${id}`},
		animations: {first_person_hold: `animation.${id}.first_person_hold`, third_person_hold: `animation.${id}.third_person_hold`},
		scripts: {animate: [{first_person_hold: 'c.is_first_person'}, {third_person_hold: '!c.is_first_person'}]},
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
		RP.file(`textures/items/${item.id}.png`, drawIcon(item), {base64: true});
		RP.file(`animations/${item.id}.animation.json`, J(holdAnimations(item)));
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

const EXAMPLE = J({namespace: 'myaddon', items: [
	{id: 'ruby_sword', kind: 'sword', colors: {main: '#e0245e', tip: '#ffd1e8', accent: '#f5c542'}, detail: 2, damage: 9},
	{id: 'ruby_pickaxe', kind: 'pickaxe', colors: {main: '#e0245e'}}
]});
let last_text = EXAMPLE;

BARS.defineActions(function() {
	new Action('item_builder', {
		name: 'AI Item Builder (Weapons & Tools)',
		icon: 'colorize',
		category: 'file',
		click() {
			const dialog = new Dialog({
				id: 'item_builder',
				title: 'AI Item Builder',
				form: {
					spec: {type: 'textarea', label: 'Item JSON', value: last_text, height: 260},
					info: {type: 'info', text: 'kind: ' + Object.keys(STATS).join(', ') + '. Preview shows the first item in the list.'}
				},
				buttons: ['1st Person', '3rd Person', 'Export .mcaddon', 'dialog.cancel'],
				cancelIndex: 3,
				onButton(index) {
					if (index == 3) return;
					try {
						last_text = dialog.getFormResult().spec;
						const items = normalizeItems(JSON.parse(last_text));
						items.forEach(item => buildModelFromSpec(item.spec, undefined, {dry: true}));
						if (index == 2) exportAddon(items);
						else preview(items[0], index == 0 ? 'first' : 'third');
					} catch (err) {
						console.error(err);
						Blockbench.showQuickMessage(err.message, 5000);
						return false;
					}
				}
			});
			dialog.show();
		}
	});
});
