const SIDES = ['Left', 'Right'] as const;

type Side = (typeof SIDES)[number];

const CORE = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] as const;
const LIMBS = ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'] as const;
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;

interface Naming {
  core: Record<(typeof CORE)[number], string>;
  limb: Record<(typeof LIMBS)[number], string>;
  finger(finger: (typeof FINGERS)[number], joint: 1 | 2): string;
  sided(name: string, side: Side): string;
}

function table(n: Naming): Record<string, string> {
  const out: Record<string, string> = { ...n.core };
  for (const side of SIDES) {
    for (const limb of LIMBS) out[`${side}${limb}`] = n.sided(n.limb[limb], side);
    for (const f of FINGERS) for (const j of [1, 2] as const) out[`${side}Hand${f}${j}`] = n.sided(n.finger(f, j), side);
  }
  return out;
}

const letter = (side: Side): string => (side === 'Left' ? 'l' : 'r');

export const FORM3D_GAME = table({
  core: { Hips: 'Hips', Spine: 'Spine', Spine1: 'Chest', Spine2: 'UpperChest', Neck: 'Neck', Head: 'Head' },
  limb: { Shoulder: 'Shoulder', Arm: 'UpperArm', ForeArm: 'LowerArm', Hand: 'Hand', UpLeg: 'UpperLeg', Leg: 'LowerLeg', Foot: 'Foot', ToeBase: 'Toes' },
  finger: (f, j) => `${f === 'Pinky' ? 'Little' : f}${j === 1 ? 'Proximal' : 'Intermediate'}`,
  sided: (name, side) => `${side}${name}`,
});

export const FORM3D_MHR = table({
  core: { Hips: 'root', Spine: 'c_spine0', Spine1: 'c_spine1', Spine2: 'c_spine3', Neck: 'c_neck', Head: 'c_head' },
  limb: { Shoulder: 'clavicle', Arm: 'uparm', ForeArm: 'lowarm', Hand: 'wrist', UpLeg: 'upleg', Leg: 'lowleg', Foot: 'foot', ToeBase: 'ball' },
  finger: (f, j) => `${f.toLowerCase()}${j}`,
  sided: (name, side) => `${letter(side)}_${name}`,
});

export const FORM3D_MPFB2 = table({
  core: { Hips: 'pelvis', Spine: 'spine_01', Spine1: 'spine_02', Spine2: 'spine_03', Neck: 'neck_01', Head: 'head' },
  limb: { Shoulder: 'clavicle', Arm: 'upperarm', ForeArm: 'lowerarm', Hand: 'hand', UpLeg: 'thigh', Leg: 'calf', Foot: 'foot', ToeBase: 'ball' },
  finger: (f, j) => `${f.toLowerCase()}_0${j}`,
  sided: (name, side) => `${name}_${letter(side)}`,
});
