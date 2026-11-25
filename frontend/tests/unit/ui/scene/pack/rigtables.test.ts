import { describe, expect, it } from 'vitest';
import { TABLES, classify, tableFor } from '@src/ui/scene/pack/rigtables';

describe('classify body bones', () => {
  it('maps prefixed Mixamo limb names with their side', () => {
    expect(classify('mixamorig:LeftArm')).toEqual({ part: 'Arm', side: 'Left' });
    expect(classify('mixamorig:LeftForeArm')).toEqual({ part: 'ForeArm', side: 'Left' });
    expect(classify('mixamorig:LeftHand')).toEqual({ part: 'Hand', side: 'Left' });
    expect(classify('mixamorig:RightUpLeg')).toEqual({ part: 'UpLeg', side: 'Right' });
    expect(classify('mixamorig:RightToeBase')).toEqual({ part: 'ToeBase', side: 'Right' });
  });

  it('maps dotted and underscored side suffixes', () => {
    expect(classify('upperarm.l')).toEqual({ part: 'Arm', side: 'Left' });
    expect(classify('lowerarm.r')).toEqual({ part: 'ForeArm', side: 'Right' });
    expect(classify('thigh_l')).toEqual({ part: 'UpLeg', side: 'Left' });
    expect(classify('shin_r')).toEqual({ part: 'Leg', side: 'Right' });
    expect(classify('foot.l')).toEqual({ part: 'Foot', side: 'Left' });
    expect(classify('toes.r')).toEqual({ part: 'ToeBase', side: 'Right' });
  });

  it('splits a side letter glued to the end of a camel case name', () => {
    expect(classify('upperarmL')).toEqual({ part: 'Arm', side: 'Left' });
  });

  it('reads a side token in the middle of the name', () => {
    expect(classify('CC_Base_L_Thigh')).toEqual({ part: 'UpLeg', side: 'Left' });
    expect(classify('Bip01 L Calf')).toEqual({ part: 'Leg', side: 'Left' });
  });

  it('maps shoulders and clavicles to the shoulder bone', () => {
    expect(classify('LeftShoulder')).toEqual({ part: 'Shoulder', side: 'Left' });
    expect(classify('clavicle.R')).toEqual({ part: 'Shoulder', side: 'Right' });
  });

  it('marks a wrist as a weak match for the hand', () => {
    expect(classify('wrist_l')).toEqual({ part: 'Hand~', side: 'Left' });
  });

  it('maps hips, pelvis and the sideless core', () => {
    expect(classify('hips')).toEqual({ part: 'Hips', side: null });
    expect(classify('pelvis')).toEqual({ part: 'Hips', side: null });
    expect(classify('CC_Base_Pelvis')).toEqual({ part: 'Hips', side: null });
    expect(classify('CC_Base_Hip')).toEqual({ part: 'Hips', side: null });
    expect(classify('CC_Hip')).toEqual({ part: 'Hips', side: null });
    expect(classify('mixamorig:Neck')).toEqual({ part: 'Neck', side: null });
    expect(classify('mixamorig:Head')).toEqual({ part: 'Head', side: null });
  });

  it('numbers spine bones and ranks the upper chest last', () => {
    expect(classify('mixamorig:Spine')).toEqual({ part: 'spine:spine:0', side: null });
    expect(classify('mixamorig:Spine2')).toEqual({ part: 'spine:spine:2', side: null });
    expect(classify('chest')).toEqual({ part: 'spine:chest:0', side: null });
    expect(classify('Chest_01')).toEqual({ part: 'spine:chest:1', side: null });
    expect(classify('UpperChest')).toEqual({ part: 'spine:chest:9', side: null });
  });
});

describe('classify fingers', () => {
  it('maps the first two finger segments', () => {
    expect(classify('mixamorig:LeftHandThumb1')).toEqual({ part: 'HandThumb1', side: 'Left' });
    expect(classify('index_proximal_l')).toEqual({ part: 'HandIndex1', side: 'Left' });
    expect(classify('pinky_intermediate_r')).toEqual({ part: 'HandPinky2', side: 'Right' });
  });

  it('drops finger segments past the second', () => {
    expect(classify('mixamorig:LeftHandThumb4')).toBeNull();
  });
});

describe('classify refusals', () => {
  it('ignores helper, twist and end bones', () => {
    expect(classify('arm_twist_l')).toBeNull();
    expect(classify('mixamorig:HeadTop_End')).toBeNull();
    expect(classify('Head_Top')).toBeNull();
    expect(classify('Hair_01')).toBeNull();
  });

  it('ignores facial and root bones', () => {
    expect(classify('jaw')).toBeNull();
    expect(classify('LeftEye')).toBeNull();
    expect(classify('Armature')).toBeNull();
    expect(classify('Root')).toBeNull();
  });

  it('ignores limb names that carry no side', () => {
    expect(classify('Leg')).toBeNull();
  });

  it('returns null for an empty name', () => {
    expect(classify('')).toBeNull();
  });
});

describe('tableFor', () => {
  it('returns the named table', () => {
    expect(tableFor('kaykit')).toBe(TABLES.kaykit);
    expect(tableFor('mixamo-prefixed').id).toBe('mixamo-prefixed');
  });

  it('falls back to the generic table for null and unknown ids', () => {
    expect(tableFor(null)).toBe(TABLES.generic);
    expect(tableFor('nope')).toBe(TABLES.generic);
  });

  it('hides held-item nodes only for the kaykit tables', () => {
    const hides = (id: string, name: string): boolean => tableFor(id).hide.some((re) => re.test(name));
    expect(hides('kaykit', '2H_Sword')).toBe(true);
    expect(hides('kaykit', 'Spellbook_open')).toBe(true);
    expect(hides('kaykit', 'Body')).toBe(false);
    expect(hides('generic', '2H_Sword')).toBe(false);
  });
});
