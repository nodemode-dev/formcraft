import { t } from '../../i18n';
import type { SkinnedInfo } from '../contract';
import { boneNamed } from '../hand';
import { boneLabel, mainBones } from '../pose/main-bones';

const FRIENDLY: ReadonlyArray<readonly [string, string]> = [
  ['Head', 'Head'],
  ['Neck', 'Neck'],
  ['Spine2', 'Upper chest'],
  ['Spine1', 'Chest'],
  ['Spine', 'Waist'],
  ['Hips', 'Hips'],
  ['LeftShoulder', 'Left shoulder'],
  ['LeftArm', 'Left upper arm'],
  ['LeftForeArm', 'Left forearm'],
  ['LeftHand', 'Left hand'],
  ['RightShoulder', 'Right shoulder'],
  ['RightArm', 'Right upper arm'],
  ['RightForeArm', 'Right forearm'],
  ['RightHand', 'Right hand'],
  ['LeftUpLeg', 'Left thigh'],
  ['LeftLeg', 'Left shin'],
  ['LeftFoot', 'Left foot'],
  ['RightUpLeg', 'Right thigh'],
  ['RightLeg', 'Right shin'],
  ['RightFoot', 'Right foot'],
];

const LABELS = new Map(FRIENDLY);

export interface BoneChoice {
  name: string;
  label: string;
}

export function boneChoices(info: SkinnedInfo): BoneChoice[] {
  const known = FRIENDLY.filter(([name]) => boneNamed(info, name) !== null);
  if (known.length >= 10) return known.map(([name, label]) => ({ name, label: t(label) }));
  return mainBones(info.bones).map((b) => ({ name: b.name, label: boneLabel(b.name) }));
}

export const boneTitle = (name: string): string => t(LABELS.get(name) ?? boneLabel(name));
