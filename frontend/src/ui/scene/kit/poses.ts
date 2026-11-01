import type * as THREE from 'three';
import type { KitPose } from '../contract';
import { Frame, tposeFrame } from './frame';
import { HUMANOID_RIG } from './rig';
import type { V3 } from './util';

export type KitPoseEx = KitPose & { hips: V3 };

export interface PoseDef {
  id: string;
  name: string;
  description: string;
  fill: (f: Frame) => void;
}

const tpose = (): Frame => tposeFrame();

export const POSE_DEFS: PoseDef[] = [
  {
    id: 'pose.tpose',
    name: 'T-pose',
    description: 'Arms straight out to the sides, the neutral reference pose every rig starts from.',
    fill: (f) => Object.assign(f, tpose()),
  },
  {
    id: 'pose.apose',
    name: 'A-pose',
    description: 'Arms angled down about forty-five degrees with open hands, a calmer reference than the T-pose.',
    fill: (f) => {
      f.arm('B', 0, 45, 0).elbow('B', 0).hand('B', 'open');
      f.core('Spine', 0, 0, 0).core('Spine1', 0, 0, 0).core('Spine2', 0, 0, 0).core('Neck', 0, 0, 0);
      f.set('B', 'Shoulder', 0, 0, 0);
      f.leg('B', 0, 0, 4);
    },
  },
  {
    id: 'pose.stand',
    name: 'Standing relaxed',
    description: 'An easy upright stance with the weight on one leg and the arms hanging loose.',
    fill: (f) => {
      f.leg('L', 3, 5, 3).leg('R', -2, 2, -2);
      f.core('Hips', 0, 4, 2).core('Spine', 3, -3, -2).core('Spine1', 2, -2, -1).core('Head', -1, 3, 1);
      f.arm('L', 4, 10).arm('R', 8, 14).elbow('B', 14);
      f.shift = [-0.012, 0, 0];
    },
  },
  {
    id: 'pose.walk',
    name: 'Walking stride',
    description: 'Mid-step with the left leg forward, the right heel lifting and the arms swinging against the legs.',
    fill: (f) => {
      f.leg('L', 26, 6).leg('R', -22, 22);
      f.flatFoot('R', -22, 22).add('R', 'Foot', 24, 0, 0);
      f.core('Hips', 1, 5, 0).core('Spine', 4, -4, 0).core('Spine1', 2, -4, 0).core('Spine2', 1, -3, 0);
      f.arm('R', 26, 8).arm('L', -22, 8).elbow('R', 28).elbow('L', 14);
    },
  },
  {
    id: 'pose.run',
    name: 'Running',
    description: 'A full sprint stride, leaning forward with a high knee and both elbows driving.',
    fill: (f) => {
      f.leg('L', 62, 88).leg('R', -30, 46);
      f.add('R', 'Foot', 28, 0, 0);
      f.core('Hips', 6, 8, 0).core('Spine', 9, -8, 0).core('Spine1', 5, -8, 0).core('Spine2', 3, -5, 0).core('Head', -8, 0, 0);
      f.arm('R', 52, 10).arm('L', -38, 10).elbow('R', 100).elbow('L', 88);
      f.hand('B', 'fist');
    },
  },
  {
    id: 'pose.sit',
    name: 'Sitting',
    description: 'Seated as if on an unseen chair, thighs level, shins vertical and hands resting on the knees.',
    fill: (f) => {
      f.leg('B', 90, 90, 3);
      f.core('Spine', 2, 0, 0).core('Spine1', 1, 0, 0).core('Spine2', 0, 0, 0).core('Neck', -2, 0, 0);
      f.arm('B', 38, 16).elbow('B', 62).hand('B', 'relaxed');
      f.shift = [0, 0, -0.1];
    },
  },
  {
    id: 'pose.kneel',
    name: 'Kneeling',
    description: 'Down on the right knee with the left foot planted, back straight and eyes ahead.',
    fill: (f) => {
      f.leg('L', 88, 90, 0);
      f.set('R', 'UpLeg', 8, 0, 0).set('R', 'Leg', 98, 0, 0).set('R', 'Foot', -12, 0, 0);
      f.core('Spine', 1, 0, 0).core('Spine1', 1, 0, 0).core('Neck', -2, 0, 0);
      f.arm('L', 40, 14).elbow('L', 64).arm('R', 8, 10).elbow('R', 18);
      f.shift = [0, 0, 0.04];
    },
  },
  {
    id: 'pose.wave',
    name: 'Waving',
    description: 'The right hand raised beside the head with the fingers open, a friendly greeting.',
    fill: (f) => {
      f.arm('R', 16, 72, 0).set('R', 'ForeArm', 0, 0, 84).hand('R', 'open');
      f.core('Spine2', 1, 0, 3).core('Head', 0, -6, -4).set('R', 'Shoulder', 0, 0, 6);
      f.leg('L', 0, 3, 2).leg('R', 0, 2, -2);
    },
  },
  {
    id: 'pose.point',
    name: 'Pointing',
    description: 'The right arm straight ahead with the index finger out, the other fingers curled.',
    fill: (f) => {
      f.arm('R', 88, 10).elbow('R', 2).hand('R', 'point');
      f.core('Spine2', 1, 10, 0).core('Spine1', 1, 5, 0).core('Head', 0, -8, 0);
      f.leg('L', 3, 4, 3).leg('R', -3, 2, -2);
    },
  },
  {
    id: 'pose.armscrossed',
    name: 'Arms crossed',
    description: 'Both forearms folded across the chest, standing with a calm, closed-off stance.',
    fill: (f) => {
      f.arm('B', 52, 8, 0);
      f.set('B', 'ForeArm', 0, -125, 0).set('B', 'Hand', 0, 0, 0);
      f.hand('B', 'cup');
      f.core('Head', 0, 0, 0).core('Spine', 1, 0, 0);
      f.leg('L', 2, 3, 3).leg('R', -1, 2, -3);
    },
  },
  {
    id: 'pose.think',
    name: 'Thinking',
    description: 'One hand at the chin, the other arm folded under it, head tilted in thought.',
    fill: (f) => {
      f.arm('R', 44, 14).set('R', 'ForeArm', 0, -140, 0).hand('R', 'cup');
      f.arm('L', 46, 8).set('L', 'ForeArm', 0, -100, 0).hand('L', 'relaxed');
      f.core('Head', 8, -10, 6).core('Neck', 4, 0, 0).core('Spine', 4, 0, 0);
      f.leg('L', 4, 8, 3).leg('R', -3, 2, -2);
      f.core('Hips', 0, 6, 2);
    },
  },
  {
    id: 'pose.hero',
    name: 'Hero stance',
    description: 'Feet planted wide, chest out, fists on hips and chin raised in a confident stance.',
    fill: (f) => {
      f.leg('B', 2, 2, 14);
      f.arm('B', -8, 38, 20).set('B', 'ForeArm', 0, -118, 0).hand('B', 'fist');
      f.core('Spine', -3, 0, 0).core('Spine1', -3, 0, 0).core('Spine2', -2, 0, 0).core('Neck', 4, 0, 0).core('Head', 6, 0, 0);
      f.set('B', 'Shoulder', 0, 0, -5);
    },
  },
  {
    id: 'pose.reach',
    name: 'Reaching up',
    description: 'Standing tall with the right arm stretched high overhead, as if reaching for a shelf.',
    fill: (f) => {
      f.arm('R', 168, -10).elbow('R', 4).hand('R', 'open');
      f.arm('L', 6, 14);
      f.core('Spine', -2, 0, 4).core('Spine1', -3, 0, 5).core('Spine2', -3, 0, 5).core('Head', -14, 0, 0).core('Neck', -6, 0, 0);
      f.set('R', 'Shoulder', 0, 0, 14);
      f.leg('L', 0, 2, 3).leg('R', 0, 2, -3);
    },
  },
  {
    id: 'pose.crouch',
    name: 'Crouching',
    description: 'Low to the ground on both feet with the back angled forward and the hands near the knees.',
    fill: (f) => {
      f.leg('B', 112, 124, 12);
      f.core('Spine', 18, 0, 0).core('Spine1', 14, 0, 0).core('Spine2', 10, 0, 0).core('Neck', -10, 0, 0).core('Head', -8, 0, 0);
      f.arm('B', 48, 12).elbow('B', 40).hand('B', 'relaxed');
      f.shift = [0, 0, -0.1];
    },
  },
];

export function buildPose(def: PoseDef): KitPoseEx {
  const f = new Frame();
  def.fill(f);
  const { quats, hips } = f.resolve();
  return { id: def.id, name: def.name, rig: HUMANOID_RIG, bones: quats, hips };
}

export function applyPose(root: THREE.Object3D, pose: KitPose & { hips?: V3 }): void {
  for (const [name, q] of Object.entries(pose.bones)) {
    const bone = root.getObjectByName(name);
    if (bone) bone.quaternion.set(q[0], q[1], q[2], q[3]);
  }
  const hips = root.getObjectByName('Hips');
  if (hips && pose.hips) hips.position.set(pose.hips[0], pose.hips[1], pose.hips[2]);
}
