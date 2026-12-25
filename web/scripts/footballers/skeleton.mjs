// The game's own footballer skeleton: 22 bones, every bone's axes aligned with the world in the
// rest pose (x = the player's left, y = up, z = forward). A bone's rotation is therefore simply
// "how much it turned from the rest pose", which keeps blending, mirroring and IK easy.
// The joints are the Rocketbox avatars' (all avatars share one skeleton), in metres.

export const BONES = [
  "pelvis", "spine", "spine1", "chest", "neck", "head",
  "clavL", "armL", "foreL", "handL",
  "clavR", "armR", "foreR", "handR",
  "thighL", "calfL", "footL", "toeL",
  "thighR", "calfR", "footR", "toeR",
];
export const PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20];

/** Our bone → bone names in the two kinds of source file. */
export const BIPED = {
  pelvis: "Bip01_Pelvis", spine: "Bip01_Spine", spine1: "Bip01_Spine1", chest: "Bip01_Spine2", neck: "Bip01_Neck", head: "Bip01_Head",
  clavL: "Bip01_L_Clavicle", armL: "Bip01_L_UpperArm", foreL: "Bip01_L_Forearm", handL: "Bip01_L_Hand",
  clavR: "Bip01_R_Clavicle", armR: "Bip01_R_UpperArm", foreR: "Bip01_R_Forearm", handR: "Bip01_R_Hand",
  thighL: "Bip01_L_Thigh", calfL: "Bip01_L_Calf", footL: "Bip01_L_Foot", toeL: "Bip01_L_Toe0",
  thighR: "Bip01_R_Thigh", calfR: "Bip01_R_Calf", footR: "Bip01_R_Foot", toeR: "Bip01_R_Toe0",
};
export const MIXAMO = {
  pelvis: "Hips", spine: "Spine", spine1: "Spine1", chest: "Spine2", neck: "Neck", head: "Head",
  clavL: "LeftShoulder", armL: "LeftArm", foreL: "LeftForeArm", handL: "LeftHand",
  clavR: "RightShoulder", armR: "RightArm", foreR: "RightForeArm", handR: "RightHand",
  thighL: "LeftUpLeg", calfL: "LeftLeg", footL: "LeftFoot", toeL: "LeftToeBase",
  thighR: "RightUpLeg", calfR: "RightLeg", footR: "RightFoot", toeR: "RightToeBase",
};
