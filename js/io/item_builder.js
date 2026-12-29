// Item Builder: paste JSON -> 3D weapon/tool model, hold preview, .mcaddon export
import {buildModelFromSpec, parseSpecText, readClipboardText} from './ai_builder';
import {paintModel, paintIcon} from './item_painter';
import {ModelLoader} from './model_loader';

const BINDING = 'q.item_slot_to_bone_name(c.item_slot)';
const HOLD = {
	first: {rotation: [66, 60, -60], position: [3, 22, 4]},
	third: {rotation: [90, 0, 0], position: [0.5, 22, -0.5]}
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

const isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isFiniteNum = v => typeof v === 'number' && Number.isFinite(v);
const isAnimScalar = v => isFiniteNum(v) || (typeof v === 'string' && v.trim() !== '');
const isAnimVec3 = v => Array.isArray(v) && v.length === 3 && v.every(isAnimScalar);
const isVec3Num = v => Array.isArray(v) && v.length === 3 && v.every(isFiniteNum);
const cleanKey = s => String(s).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
const VIEW_COND = {first: 'c.is_first_person', third: '!c.is_first_person'};
const wrapViewCond = (cond, view) => VIEW_COND[view] ? `(${VIEW_COND[view]}) && (${cond})` : cond;

function normalizeCube(c, label) {
	if (!isPlainObject(c)) throw new Error(`${label} must be an object`);
	let from = c.from, to = c.to;
	if (!isVec3Num(from) && isVec3Num(c.origin) && isVec3Num(c.size)) {
		from = c.origin.slice();
		to = [0, 1, 2].map(i => from[i] + c.size[i]);
	} else if (isVec3Num(from) && !isVec3Num(to) && isVec3Num(c.size)) {
		to = [0, 1, 2].map(i => from[i] + c.size[i]);
	}
	if (!isVec3Num(from) || !isVec3Num(to)) {
		throw new Error(`${label} needs "from" and "to" (or "origin" and "size") as [x, y, z] numbers`);
	}
	return {...c, from: from.slice(), to: to.slice()};
}

function normalizeBoneList(bones, itemLabel, knownBones, allCubes, depth = 0) {
	if (!Array.isArray(bones)) throw new Error(`${itemLabel}: "bones" must be an array`);
	if (depth > 32) throw new Error(`${itemLabel}: bone nesting is deeper than 32 levels`);
	return bones.map((b, i) => {
		const bLabel = `${itemLabel}, bone #${i + 1}`;
		if (!isPlainObject(b)) throw new Error(`${bLabel} must be an object`);
		const name = cleanKey(b.name || '');
		if (!name) throw new Error(`${bLabel} needs a valid "name"`);
		if (knownBones.has(name)) throw new Error(`${itemLabel}: duplicate bone name "${name}"`);
		knownBones.add(name);
		if (b.pivot !== undefined && !isVec3Num(b.pivot)) throw new Error(`${itemLabel}, bone "${name}": "pivot" must be [x, y, z] numbers`);
		if (b.rotation !== undefined && !isVec3Num(b.rotation)) throw new Error(`${itemLabel}, bone "${name}": "rotation" must be [x, y, z] numbers`);
		const cubes = (b.cubes ?? []).map((cb, ci) => {
			const norm = normalizeCube(cb, `${itemLabel}, bone "${name}", cube #${ci + 1}`);
			allCubes.push(norm);
			return norm;
		});
		if (b.cubes !== undefined && !Array.isArray(b.cubes)) throw new Error(`${itemLabel}, bone "${name}": "cubes" must be an array`);
		const children = b.children ? normalizeBoneList(b.children, itemLabel, knownBones, allCubes, depth + 1) : [];
		return {
			...b,
			name,
			pivot: b.pivot ? b.pivot.slice() : [0, 0, 0],
			rotation: b.rotation ? b.rotation.slice() : [0, 0, 0],
			cubes,
			...(children.length ? {children} : {})
		};
	});
}

function validateChannelValue(val, label) {
	if (isAnimVec3(val)) return {value: val.slice(), maxTime: 0, isKeyframed: false};
	if (!isPlainObject(val)) {
		throw new Error(`${label} must be [x, y, z] or a keyframe map like {"0": [0, 0, 0], "0.2": [0, 10, 0]}`);
	}
	const entries = Object.entries(val);
	if (!entries.length) throw new Error(`${label} keyframe map cannot be empty`);
	const out = {};
	let maxTime = 0;
	for (let [ts, kf] of entries) {
		const t = Number(ts);
		if (ts.trim() === '' || !Number.isFinite(t) || t < 0) {
			throw new Error(`${label}: invalid keyframe time "${ts}" (use a number >= 0)`);
		}
		maxTime = Math.max(maxTime, t);
		if (isAnimVec3(kf)) {
			out[ts] = kf.slice();
		} else if (isPlainObject(kf)) {
			if (kf.post === undefined && kf.pre === undefined) {
				throw new Error(`${label} at ${ts}s: keyframe object needs "post" or "pre" as [x, y, z]`);
			}
			if (kf.post !== undefined && !isAnimVec3(kf.post)) throw new Error(`${label} at ${ts}s: "post" must be [x, y, z]`);
			if (kf.pre !== undefined && !isAnimVec3(kf.pre)) throw new Error(`${label} at ${ts}s: "pre" must be [x, y, z]`);
			if (kf.lerp_mode !== undefined && !['linear', 'catmullrom', 'step', 'bezier'].includes(kf.lerp_mode)) {
				throw new Error(`${label} at ${ts}s: unknown lerp_mode "${kf.lerp_mode}" (use linear, catmullrom, step, or bezier)`);
			}
			out[ts] = {...kf};
		} else {
			throw new Error(`${label} at ${ts}s: keyframe must be [x, y, z] or {"post": [x, y, z], "lerp_mode": "catmullrom"}`);
		}
	}
	return {value: out, maxTime, isKeyframed: true};
}

function validateAnimConfig(cfg, key, label) {
	if (cfg === undefined || cfg === false) return;
	if (cfg === true && key === 'out') return;
	if (!isPlainObject(cfg)) throw new Error(`${label}: "${key}" must be an object or false`);
	const tKey = key === 'use' ? 'duration' : 'time';
	if (cfg[tKey] !== undefined && (!isFiniteNum(cfg[tKey]) || cfg[tKey] <= 0)) {
		throw new Error(`${label}: "${key}.${tKey}" must be a number > 0`);
	}
	if (key !== 'use' && cfg.drop !== undefined && !isFiniteNum(cfg.drop)) {
		throw new Error(`${label}: "${key}.drop" must be a finite number`);
	}
	if (key === 'use' && cfg.slowdown !== undefined && (!isFiniteNum(cfg.slowdown) || cfg.slowdown < 0 || cfg.slowdown > 1)) {
		throw new Error(`${label}: "use.slowdown" must be a number between 0 and 1`);
	}
	if (key === 'use' && cfg.animation !== undefined && (typeof cfg.animation !== 'string' || !cfg.animation.trim())) {
		throw new Error(`${label}: "use.animation" must be a non-empty string`);
	}
	if (key === 'out' && cfg.when !== undefined && (typeof cfg.when !== 'string' || !cfg.when.trim())) {
		throw new Error(`${label}: "out.when" must be a non-empty Molang string`);
	}
}

export function parseCustomAnimations(item) {
	const raw = item.animations;
	if (raw === undefined || raw === null) return [];
	const itemLabel = `Item "${item.id}"`;
	if (!isPlainObject(raw)) throw new Error(`${itemLabel}: "animations" must be an object`);
	const knownBones = item.bone_names instanceof Set ? item.bone_names : new Set(['root_item']);
	const RESERVED_CTRL = new Set(['use_control', 'out_control']);
	const list = [];
	const seen = new Set();
	for (let [rawKey, def] of Object.entries(raw)) {
		const stripped = rawKey.replace(/^animation\.[^.]+\./, '').replace(/^animation\./, '');
		const key = cleanKey(stripped);
		if (!key) throw new Error(`${itemLabel}: animation key "${rawKey}" is invalid`);
		if (RESERVED_CTRL.has(key) || key.endsWith('_control')) throw new Error(`${itemLabel}: animation name "${key}" is reserved`);
		if (seen.has(key)) throw new Error(`${itemLabel}: duplicate animation name "${key}"`);
		seen.add(key);
		const aLabel = `${itemLabel}, animation "${key}"`;
		if (!isPlainObject(def)) throw new Error(`${aLabel} must be an object`);
		if (!isPlainObject(def.bones) || !Object.keys(def.bones).length) {
			throw new Error(`${aLabel} needs a non-empty "bones" object (known bones: ${[...knownBones].join(', ')})`);
		}
		let loop = def.loop;
		if (loop === 'once') loop = false;
		else if (loop === 'loop') loop = true;
		if (loop !== undefined && typeof loop !== 'boolean' && loop !== 'hold_on_last_frame') {
			throw new Error(`${aLabel}: "loop" must be true, false, or "hold_on_last_frame"`);
		}
		let len = def.animation_length ?? def.length;
		if (len !== undefined && (!isFiniteNum(len) || len <= 0)) {
			throw new Error(`${aLabel}: "length" / "animation_length" must be a number > 0`);
		}
		let view = def.view;
		if (view === undefined) {
			view = key.endsWith('_first') ? 'first' : key.endsWith('_third') ? 'third' : 'both';
		} else if (!['first', 'third', 'both'].includes(view)) {
			throw new Error(`${aLabel}: "view" must be "first", "third", or "both"`);
		}
		let when = def.when;
		if (when !== undefined) {
			if (typeof when !== 'string' || !when.trim()) throw new Error(`${aLabel}: "when" must be a non-empty Molang string`);
			when = when.trim();
		}
		let blend = def.blend_transition;
		if (blend !== undefined && (!isFiniteNum(blend) || blend < 0)) {
			throw new Error(`${aLabel}: "blend_transition" must be a number >= 0`);
		}
		if (def.controller !== undefined && typeof def.controller !== 'boolean') {
			throw new Error(`${aLabel}: "controller" must be true or false`);
		}
		const bones = {};
		let maxTime = 0, anyKeyframed = false;
		for (let [rawBone, channels] of Object.entries(def.bones)) {
			const bName = cleanKey(rawBone);
			if (!bName || !knownBones.has(bName)) {
				throw new Error(`${aLabel}: unknown bone "${rawBone}". Known bones: ${[...knownBones].join(', ')}`);
			}
			if (!isPlainObject(channels)) throw new Error(`${aLabel}, bone "${bName}" must be an object`);
			const validChannels = {};
			for (let [ch, val] of Object.entries(channels)) {
				if (!['position', 'rotation', 'scale'].includes(ch)) {
					throw new Error(`${aLabel}, bone "${bName}": unknown channel "${ch}" (use position, rotation, or scale)`);
				}
				const parsed = validateChannelValue(val, `${aLabel}, bone "${bName}", "${ch}"`);
				validChannels[ch] = parsed.value;
				maxTime = Math.max(maxTime, parsed.maxTime);
				if (parsed.isKeyframed) anyKeyframed = true;
			}
			if (!Object.keys(validChannels).length) {
				throw new Error(`${aLabel}, bone "${bName}" needs at least one channel (position, rotation, or scale)`);
			}
			bones[bName] = validChannels;
		}
		const anim = {bones};
		if (loop !== undefined) anim.loop = loop;
		if (len !== undefined) anim.animation_length = len;
		else if (anyKeyframed && maxTime > 0) anim.animation_length = maxTime;
		const useController = when ? (def.controller ?? loop !== true) : false;
		list.push({key, name: `animation.${item.id}.${key}`, view, when, blend_transition: blend, useController, anim});
	}
	return list;
}

export function normalizeItems(data) {
	if (!isPlainObject(data) && !Array.isArray(data)) {
		throw new Error('JSON must be an item object, an array of items, or {"namespace": "...", "items": [...]}');
	}
	const list = Array.isArray(data) ? data : data.items || [data];
	if (!Array.isArray(list) || !list.length) throw new Error('"items" must be a non-empty array');
	const namespace = cleanKey(data.namespace || 'custom') || 'custom';
	return list.map((it, i) => {
		if (!isPlainObject(it)) throw new Error(`Item #${i + 1} must be an object`);
		const id = cleanKey(it.id || `item_${i + 1}`) || `item_${i + 1}`;
		const itemLabel = `Item "${id}"`;
		const kind = it.kind || 'sword';
		const hasBones = Array.isArray(it.bones) && it.bones.length > 0;
		const rawCubes = it.cubes !== undefined ? it.cubes : (kind === 'custom' && hasBones ? [] : templateCubes(kind, it.colors));
		if (!Array.isArray(rawCubes)) {
			throw new Error(`${itemLabel}: unknown kind "${kind}". Use: ${Object.keys(STATS).join(', ')}, "custom" (with "bones"), or give "cubes"`);
		}
		if (it.extra_cubes !== undefined && !Array.isArray(it.extra_cubes)) {
			throw new Error(`${itemLabel}: "extra_cubes" must be an array`);
		}
		if (it.hold !== undefined && !isPlainObject(it.hold)) throw new Error(`${itemLabel}: "hold" must be an object`);
		validateAnimConfig(it.equip, 'equip', itemLabel);
		validateAnimConfig(it.out, 'out', itemLabel);
		validateAnimConfig(it.use, 'use', itemLabel);

		const allCubes = [];
		const baseCubes = rawCubes.concat(it.extra_cubes || []).map((cb, ci) => {
			const norm = normalizeCube(cb, `${itemLabel}, cube #${ci + 1}`);
			allCubes.push(norm);
			return norm;
		});
		const boneNames = new Set(['root_item']);
		const children = it.bones !== undefined ? normalizeBoneList(it.bones, itemLabel, boneNames, allCubes) : [];
		if (!allCubes.length) throw new Error(`${itemLabel} has no cubes`);
		const root = {name: 'root_item', pivot: [0, 0, 0], cubes: baseCubes, ...(children.length ? {children} : {})};
		const item = {
			...it, id, kind, namespace: cleanKey(it.namespace || namespace) || 'custom',
			name: it.name || id.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
			spec: {name: id, bones: [root]},
			all_cubes: allCubes,
			bone_names: boneNames
		};
		item.custom_animations = parseCustomAnimations(item);
		return item;
	});
}

// Exact screen "down" for attachable_first (Euler(-95, 45, 115, 'ZYX') + camera [0,19,-40]->[0,16,0])
const DOWN = [0.59, 0.65, 0.48];
const drop = n => DOWN.map(v => Math.round(v * n * 100) / 100);
const keys = list => Object.fromEntries(list.map(([t, v]) => [t.toFixed(2), v]));
// Equip and Out (opposite of Equip) are on unless set to false. Use (cast) only when the item has "use"
const equipOf = item => item.equip !== false && {time: 0.35, drop: 26, ...(isPlainObject(item.equip) ? item.equip : {})};
export const outOf = item => {
	if (item.out === false) return false;
	if (item.out === undefined) return equipOf(item);
	const base = equipOf(item) || {time: 0.35, drop: 26};
	return {...base, ...(isPlainObject(item.out) ? item.out : {})};
};
const useOf = item => item.use && {duration: 1.2, animation: 'bow', slowdown: 0.35, ...item.use};

export function extraAnimations(item) {
	const animations = {};
	const equip = equipOf(item), out = outOf(item), use = useOf(item);
	if (equip) {
		const t = equip.time;
		// rises from below, goes a bit too high, settles
		animations[`animation.${item.id}.equip_first`] = {loop: 'hold_on_last_frame', animation_length: t, bones: {root_item: {
			position: keys([[0, drop(equip.drop)], [t * 0.7, drop(-1.2)], [t, [0, 0, 0]]])
		}}};
	}
	if (out) {
		const t = out.time;
		// exact opposite of equip_first: lifts slightly, then drops off-screen
		animations[`animation.${item.id}.out_first`] = {loop: 'hold_on_last_frame', animation_length: t, bones: {root_item: {
			position: keys([[0, [0, 0, 0]], [t * 0.3, drop(-1.2)], [t, drop(out.drop)]])
		}}};
	}
	if (use) {
		const d = use.duration;
		// screen-aligned raise, charge tremor, then push forward toward crosshair (+X rotates tip forward in 1st person)
		animations[`animation.${item.id}.use_first`] = {loop: 'hold_on_last_frame', animation_length: d, bones: {root_item: {
			position: keys([[0, [0, 0, 0]], [d * 0.2, drop(-3)], [d * 0.8, drop(-3.5)], [d * 0.9, [2.8, -4.0, -2.0]], [d, [0, 0, 0]]]),
			rotation: keys([[0, [0, 0, 0]], [d * 0.2, [-12, 0, 0]], [d * 0.35, [-12, 4, 0]], [d * 0.5, [-12, -5, 0]],
				[d * 0.65, [-14, 6, 0]], [d * 0.8, [-16, -7, 0]], [d * 0.9, [32, -8, 0]], [d, [0, 0, 0]]])
		}}};
		animations[`animation.${item.id}.use_third`] = {loop: 'hold_on_last_frame', animation_length: d, bones: {root_item: {
			rotation: keys([[0, [0, 0, 0]], [d * 0.25, [-42, 0, 0]], [d * 0.5, [-42, 8, 0]], [d * 0.75, [-44, -8, 0]], [d * 0.9, [34, 0, 0]], [d, [0, 0, 0]]])
		}}};
	}
	for (let ca of (item.custom_animations || parseCustomAnimations(item))) {
		animations[ca.name] = ca.anim;
	}
	return animations;
}

// Controllers restart one-shot animations from frame 0 whenever their condition turns true
export function animationControllers(item) {
	const controllers = {};
	const {id} = item;
	if (useOf(item)) {
		const using = 'q.main_hand_item_use_duration > 0.0';
		controllers[`controller.animation.${id}.use`] = {
			initial_state: 'default',
			states: {
				default: {transitions: [{using}]},
				using: {
					animations: [{use_first: 'c.is_first_person'}, {use_third: '!c.is_first_person'}],
					blend_transition: 0.1,
					transitions: [{default: `!(${using})`}]
				}
			}
		};
	}
	const custom = item.custom_animations || parseCustomAnimations(item);
	const out = outOf(item);
	if (out && out.when && !custom.some(a => a.key === 'out_first')) {
		const cond = wrapViewCond(out.when, 'first');
		controllers[`controller.animation.${id}.out`] = {
			initial_state: 'default',
			states: {
				default: {transitions: [{active: cond}]},
				active: {
					animations: ['out_first'],
					blend_transition: 0.05,
					transitions: [{default: `!(${cond})`}]
				}
			}
		};
	}
	for (let ca of custom) {
		if (!ca.useController) continue;
		const cond = wrapViewCond(ca.when, ca.view);
		controllers[`controller.animation.${id}.${ca.key}`] = {
			initial_state: 'default',
			states: {
				default: {transitions: [{active: cond}]},
				active: {
					animations: [ca.key],
					blend_transition: ca.blend_transition ?? 0.1,
					transitions: [{default: `!(${cond})`}]
				}
			}
		};
	}
	return Object.keys(controllers).length ? {format_version: '1.10.0', animation_controllers: controllers} : null;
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
	paintModel(model, item.all_cubes || item.spec.bones[0].cubes, item);
	item.png = model.textures[0].source.split(',')[1];
	Codecs.project.load(model, {path: item.id + '.bbmodel', no_file: true});
	Formats.bedrock.convertTo();
	Project.geometry_name = item.id;
	Group.all.find(g => g.name == 'root_item').bedrock_binding = BINDING;
	AnimationCodec.codecs.bedrock.loadFile({path: '', json: holdAnimations(item)});
}

// action: 'equip', 'out', 'use', or any custom animation key plays on top of the hold pose
function preview(item, view, action, rawKey) {
	openItem(item);
	Modes.options.animate.select();
	const select = BarItems.bedrock_animation_mode;
	select.set('attachable_' + view);
	select.onChange.call(select);
	const anim = Animation.all.find(a => a.name.endsWith(`${view}_person_hold`));
	if (anim) anim.select();
	const target = rawKey || (action && `${action}_${view}`);
	const extra = target && (Animation.all.find(a => a.name.endsWith(`.${target}`)) || (action && Animation.all.find(a => a.name.endsWith(`.${action}`))));
	if (extra) {
		extra.select();
		if (anim) anim.playing = true;
		Timeline.setTime(0);
		Timeline.start();
		Blockbench.showQuickMessage(`Playing: ${extra.name.split('.').pop()}`, 2000);
	} else if (target) {
		Blockbench.showQuickMessage(`This item has no "${target}" animation`, 3000);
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

export function attachable(item) {
	const {id} = item;
	const animations = {first_person_hold: `animation.${id}.first_person_hold`, third_person_hold: `animation.${id}.third_person_hold`};
	const animate = [{first_person_hold: 'c.is_first_person'}, {third_person_hold: '!c.is_first_person'}];
	if (equipOf(item)) {
		animations.equip_first = `animation.${id}.equip_first`;
		animate.push({equip_first: 'c.is_first_person'});
	}
	const custom = item.custom_animations || parseCustomAnimations(item);
	const out = outOf(item);
	if (out) {
		// Registered without auto-playing so it doesn't hide the held item; only auto-runs when "out.when" is set
		animations.out_first = `animation.${id}.out_first`;
		if (out.when && !custom.some(a => a.key === 'out_first')) {
			animations.out_control = `controller.animation.${id}.out`;
			animate.push('out_control');
		}
	}
	if (useOf(item)) {
		animations.use_first = `animation.${id}.use_first`;
		animations.use_third = `animation.${id}.use_third`;
		animations.use_control = `controller.animation.${id}.use`;
		animate.push('use_control');
	}
	for (let ca of custom) {
		animations[ca.key] = ca.name;
		if (!ca.when) continue;
		if (ca.useController) {
			const ctrlKey = `${ca.key}_control`;
			animations[ctrlKey] = `controller.animation.${id}.${ca.key}`;
			animate.push(ctrlKey);
		} else {
			animate.push({[ca.key]: wrapViewCond(ca.when, ca.view)});
		}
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
		const controllers = animationControllers(item);
		if (controllers) RP.file(`animation_controllers/${item.id}.animation_controllers.json`, J(controllers));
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
let selected_anim = 0;

const AI_PROMPT = `Reply with only JSON for a Minecraft Bedrock item builder:
{"namespace": "myaddon", "items": [{"id": "frost_sword", "kind": "sword", "damage": 8, "durability": 500, "detail": 2,
"colors": {"main": "#1f6fd6", "tip": "#9ff3ff", "handle": "#6b4423", "accent": "#c9a227", "gem": "#e0245e"},
"equip": {"time": 0.35, "drop": 26}, "out": {"time": 0.35, "drop": 26},
"use": {"duration": 1.2, "animation": "bow", "slowdown": 0.35},
"animations": {
  "attack_first": {"view": "first", "when": "variable.attack_time > 0.0", "loop": false, "length": 0.3, "blend_transition": 0.05,
    "bones": {"root_item": {"rotation": {"0": [0, 0, 0], "0.1": [-45, 0, 15], "0.3": [0, 0, 0]}, "position": {"0": [0, 0, 0], "0.1": [0, 0, -2], "0.3": [0, 0, 0]}}}},
  "idle_spin": {"view": "both", "when": "1", "loop": true,
    "bones": {"orb": {"rotation": [0, "q.life_time * 90", 0]}}}
}}]}
kind: ${Object.keys(STATS).join(', ')} (or "custom" with "bones"). detail: 1, 2 or 4.
Own 2D icon: "icon": {"palette": {"a": "#ff0000"}, "rows": [16 strings of 16 chars, "." = empty]}.
Own model texture: "texture": {"palette": {"a": "#ffffff"}, "blade": {"east": ["a..", ".a."], "west": ["a.."]}}. Keys are cube names, faces are north, south, east, west, up, down or all; rows repeat, "." keeps auto shading.
Custom shape: "cubes" (replaces template) or "extra_cubes" (adds to template): [{"name": "blade", "from": [-0.5, 6, -2], "to": [0.5, 20, 2], "paint": "#cccccc", "material": "metal"}].
Moving sub-parts: add "bones": [{"name": "orb", "pivot": [0, 27, 0], "cubes": [...], "children": [...]}] (child bones under "root_item"; animations can target "root_item" or any child bone name).
Built-in animations:
- "equip": {"time": 0.35, "drop": 26} rises from below off-screen when taken in hand (on by default, false = off).
- "out": {"time": 0.35, "drop": 26} exact opposite of equip (lifts slightly, drops off-screen; on by default when equip is on, false = off). Add optional "when": "<molang>" only if you want it auto-triggered in Bedrock (Bedrock hides unequipped attachables immediately on hotbar switch).
- "use": {"duration": 1.2, "animation": "bow", "slowdown": 0.35} adds a cast animation on long press (q.main_hand_item_use_duration > 0.0).
Custom animations ("animations"): key becomes animation.<id>.<key>. Each entry supports:
- "view": "first", "third", or "both" (default inferred from _first/_third suffix, else "both").
- "when": optional Molang trigger (e.g. "variable.attack_time > 0.0", "q.is_sneaking", "q.is_sprinting", "q.modified_move_speed > 0.1", "1"). Omit "when" to export/preview without auto-playing.
- "loop": true, false, or "hold_on_last_frame". "length": seconds (> 0, auto-detected from keyframes if omitted). "blend_transition": seconds (>= 0). "controller": true/false (defaults to true for one-shot with "when", false for loop:true).
- "bones": {<bone_name>: {"position"|"rotation"|"scale": [x,y,z] (numbers or Molang strings) OR {"0": [x,y,z], "0.2": {"post": [x,y,z], "lerp_mode": "catmullrom"}}}}.
Put several objects in "items" to get several items in one addon.
Y is up, the hand grips around y = 1, keep X centred, use whole number sizes. material: metal, wood, leather, gem.`;

// Preview-only player rightArm animation so Hold/Play on Player looks like a real player animation
export function buildPlayerPreviewAnim(action, length = 0.35) {
	const d = Math.max(0.2, Number(length) || 0.35);
	const kind = String(action || '').toLowerCase();
	let rotation;
	if (kind.includes('attack')) {
		rotation = keys([
			[0, [0, 0, 0]],
			[d * 0.28, [-115, 16, 0]],
			[d * 0.62, [-24, -18, 0]],
			[d, [0, 0, 0]]
		]);
	} else if (kind.includes('use')) {
		rotation = keys([
			[0, [0, 0, 0]],
			[d * 0.22, [-78, 10, -6]],
			[d * 0.55, [-84, 12, -4]],
			[d * 0.8, [-86, 12, -8]],
			[d * 0.9, [-36, 0, 0]],
			[d, [0, 0, 0]]
		]);
	} else if (kind.includes('equip')) {
		rotation = keys([[0, [36, 0, 0]], [d * 0.7, [-10, 0, 0]], [d, [0, 0, 0]]]);
	} else if (kind.includes('out')) {
		rotation = keys([[0, [0, 0, 0]], [d * 0.3, [-10, 0, 0]], [d, [36, 0, 0]]]);
	} else {
		rotation = keys([[0, [-14, 0, 0]], [d, [-14, 0, 0]]]);
	}
	return {
		format_version: '1.8.0',
		animations: {
			'animation.player.preview_action': {
				loop: kind === 'idle' || kind.includes('spin') ? true : 'hold_on_last_frame',
				animation_length: d,
				bones: {rightArm: {rotation}}
			}
		}
	};
}

// Merge one or more uploaded JSON files into a single validated spec without internal metadata
export function mergeUploadedFiles(files) {
	if (!Array.isArray(files) || !files.length) return {text: '', items: [], errors: ['No files selected']};
	if (files.length === 1) {
		const rawText = String(files[0].content);
		const name = files[0].name || files[0].path || 'file 1';
		try {
			const items = normalizeItems(parseSpecText(rawText).spec);
			return {text: rawText, items, errors: []};
		} catch (err) {
			return {text: rawText, items: [], errors: [`${name}: ${err.message}`]};
		}
	}
	const mergedRaw = [];
	const allItems = [];
	const errors = [];
	let firstNs = null;
	for (let i = 0; i < files.length; i++) {
		const file = files[i];
		const label = file.name || file.path || `file ${i + 1}`;
		try {
			const raw = parseSpecText(String(file.content)).spec;
			const normalized = normalizeItems(raw);
			const rawList = Array.isArray(raw) ? raw : raw.items || [raw];
			const fileNs = !Array.isArray(raw) && raw.namespace ? raw.namespace : undefined;
			if (!firstNs && fileNs) firstNs = fileNs;
			rawList.forEach((rawIt, idx) => {
				const ns = rawIt.namespace || fileNs || normalized[idx]?.namespace;
				mergedRaw.push(ns ? {...rawIt, namespace: ns} : rawIt);
			});
			allItems.push(...normalized);
		} catch (err) {
			errors.push(`${label}: ${err.message}`);
		}
	}
	const text = mergedRaw.length ? J({namespace: firstNs || 'custom', items: mergedRaw}) : '';
	return {text, items: allItems, errors};
}

// Loads Blockbench's Bedrock player, puts the item in its right hand and plays hold + optional action + arm motion
async function holdOnPlayer(item, view = 'third', action, rawKey) {
	openItem(item);
	await ModelLoader.loaders.bedrock_player_model.onStart();
	Modes.options.animate.select();
	const select = BarItems.bedrock_animation_mode;
	if (select) {
		select.set('attachable_' + view);
		select.onChange.call(select);
	}
	const holdSuffix = view === 'first' ? 'first_person_hold' : 'third_person_hold';
	const hold = Animation.all.find(a => a.name.endsWith(holdSuffix));
	if (hold) {
		hold.select();
		hold.playing = true;
	}
	let extra = null;
	if (action || rawKey) {
		const preferThird = view === 'third' && rawKey && rawKey.endsWith('_first') ? rawKey.replace(/_first$/, '_third') : null;
		const candidates = [preferThird, rawKey, action && `${action}_${view}`, action && `${action}_first`, action].filter(Boolean);
		for (let target of candidates) {
			extra = Animation.all.find(a => a.name.endsWith(`.${target}`));
			if (extra) break;
		}
		if (extra) {
			// Inject preview-only rightArm swing/raise animation alongside the weapon animation
			const playerAnimJson = buildPlayerPreviewAnim(action || rawKey, extra.length || 0.35);
			AnimationCodec.codecs.bedrock.loadFile({path: '', json: playerAnimJson});
			const playerAnim = Animation.all.find(a => a.name === 'animation.player.preview_action');
			if (playerAnim) {
				if (typeof playerAnim.setScopeFromAnimators === 'function') playerAnim.setScopeFromAnimators();
				playerAnim.playing = true;
			}
			extra.select();
			extra.playing = true;
			Timeline.setTime(0);
			Timeline.start();
			Blockbench.showQuickMessage(`Player preview: ${extra.name.split('.').pop()}`, 2500);
		} else {
			Blockbench.showQuickMessage(`This item has no "${rawKey || action}" animation`, 3000);
		}
	}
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
			const anims = items.reduce((n, item) => n + item.custom_animations.length, 0);
			show([`\u2714 Ready: ${items.length} item(s), ${cubes} cubes${anims ? `, ${anims} custom anim(s)` : ''}`], 'ok');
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
	// Opens every item in its own separate tab, identical to building one by one
	function buildAll(items) {
		for (let item of items) openItem(item);
		Blockbench.showQuickMessage(`Built ${items.length} item(s) in separate tabs`, 2500);
	}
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
		Blockbench.import({extensions: ['json', 'txt'], type: 'Item JSON', readtype: 'text', multiple: true}, files => {
			if (!files || !files.length) return;
			const merged = mergeUploadedFiles(files);
			if (merged.text) {
				dialog.setFormValues({spec: merged.text}, false);
				last_text = merged.text;
			}
			if (merged.errors.length) {
				const lines = merged.errors.map(e => '\u2716 ' + e);
				if (merged.items.length) lines.unshift(`Loaded ${merged.items.length} valid item(s) from remaining file(s):`);
				show(lines, 'error');
				return;
			}
			selected = 0;
			selected_anim = 0;
			const checked = check();
			if (checked && and_build) {
				if (files.length > 1 || checked.length > 1) run(buildAll);
				else run(build);
			}
		});
	}
	function pickCustomAnim(item, step = 0) {
		const list = item.custom_animations || [];
		if (!list.length) {
			Blockbench.showQuickMessage('No custom "animations" in this item JSON', 3000);
			return null;
		}
		selected_anim = (selected_anim % list.length + step + list.length) % list.length;
		return list[selected_anim];
	}
	function previewCustom(item, step = 0) {
		const ca = pickCustomAnim(item, step);
		if (ca) preview(item, ca.view === 'third' ? 'third' : 'first', ca.key, ca.key);
	}
	function playerCustom(item, step = 0) {
		const ca = pickCustomAnim(item, step);
		if (ca) return holdOnPlayer(item, 'third', ca.key, ca.key);
	}
	const row = (buttons, click) => ({type: 'buttons', buttons, click});

	dialog = new Dialog({
		id: 'item_builder',
		title: 'AI Item Builder v11',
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
			upload_tools: row(['Upload JSON(s)', 'Upload & Build All'], i => upload(i == 1)),
			spec: {type: 'textarea', label: 'Item JSON', full_width: true, value: last_text,
				height: Math.round(Math.max(130, Math.min(340, window.innerHeight * (window.innerWidth < 720 ? 0.3 : 0.42))))},
			check_tools: row(['Check', 'Copy Problems for AI'], i => {
				if (i == 0) return check();
				if (check()) return Blockbench.showQuickMessage('No problems found', 1500);
				else Clipbench.setText(`Fix this item JSON. Problem: ${status.textContent}\n\n${getText()}`);
				Blockbench.showQuickMessage('Copied', 1500);
			}),
			item_tools: row(['\u25c0 Prev', 'Next \u25b6', 'Build All Tabs'], i => i == 2 ? run(buildAll) : change(i ? 1 : -1)),
			preview_tools: row(['1st Person', '3rd Person', 'Hold on Player'], i => run(items => (
				i == 2 ? holdOnPlayer(current(items)) : preview(current(items), i ? 'third' : 'first')
			))),
			action_tools: row(['Play Equip', 'Play Out', 'Play Use (1st)', 'Play Use (3rd)'], i => run(items => {
				if (i == 0) return preview(current(items), 'first', 'equip');
				if (i == 1) return preview(current(items), 'first', 'out');
				return preview(current(items), i == 3 ? 'third' : 'first', 'use');
			})),
			custom_anim_tools: row(['\u25c0 Anim', 'Play Custom Anim', 'Anim \u25b6'], i => run(items => (
				previewCustom(current(items), i == 0 ? -1 : i == 2 ? 1 : 0)
			))),
			player_anim_tools: row(['Player: Equip', 'Player: Out', 'Player: Use', 'Player: Anim'], i => run(items => {
				const it = current(items);
				if (i == 0) return holdOnPlayer(it, 'first', 'equip');
				if (i == 1) return holdOnPlayer(it, 'first', 'out');
				if (i == 2) return holdOnPlayer(it, 'third', 'use');
				return playerCustom(it, 0);
			})),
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
