// The footballers' movements and where each one comes from.
//   rocketbox: Microsoft Rocketbox motion capture (MIT licence)
//   mixamo:    Mixamo motion capture (royalty-free inside a game; the original files are not
//              redistributed, only this game's converted clips)
//
// gait     a walking or running loop (number of full strides in it)
// loop     any other loop
// from/to  the part of the file to use, in seconds
// contact  the second the ball is met (in the original file)
// fps      frames kept per second (default 30; calm movements need fewer)
export const CLIPS = [
  // Moving about
  { name: "walk", rocketbox: "m_walk_neutral", gait: 1 },
  { name: "jog", rocketbox: "m_run_slow_01", gait: 1 },
  { name: "run", rocketbox: "m_run_neutral", gait: 1 },
  { name: "sprint", rocketbox: "m_run_fast_01", gait: 1 },
  { name: "back", mixamo: "Jog Backward Diagonal", gait: 1 },
  { name: "strafe", mixamo: "Jog Strafe Left", gait: 1 },
  { name: "diag", mixamo: "Jog Forward Diagonal", gait: 1 },
  // Standing
  { name: "ready", mixamo: "Offensive Idle", loop: true, fps: 15 },
  { name: "idle1", rocketbox: "m_idle_breathe_01", loop: true, fps: 12 },
  { name: "idle2", rocketbox: "m_idle_neutral_01", loop: true, fps: 12 },
  { name: "idle3", rocketbox: "m_idle_breathe_02", loop: true, fps: 12 },
  { name: "look", rocketbox: "m_idle_look_around_01", loop: true, fps: 15 },
  { name: "shakeArms", rocketbox: "m_idle_shake_arms_01", loop: true },
  { name: "shakeLeg", rocketbox: "m_idle_shake_leg_01", loop: true, fps: 20 },
  { name: "rollHead", rocketbox: "m_idle_roll_head_01", loop: true, fps: 15 },
  { name: "keeperHold", mixamo: "Goalkeeper Scoop", from: 1.75, to: 2.6, loop: true, fps: 15 },
  // Feelings
  { name: "clap", rocketbox: "m_claphands_01", from: 0.7, to: 4.4, loop: true },
  { name: "deny", rocketbox: "m_gestic_listen_deny_05", fps: 15 },
  { name: "shrug", rocketbox: "m_gestic_shrug_01", fps: 20 },
  { name: "armsUp", rocketbox: "m_cheer_04", from: 0.1, to: 4.6, fps: 20 },
  { name: "fistPump", rocketbox: "m_cheer_05", from: 0.1, to: 3.2, fps: 24 },
  { name: "party", rocketbox: "m_cheer_02", from: 1.6, to: 6.4, fps: 24 },
  { name: "salute", rocketbox: "m_cheer_02", from: 10.2, to: 13.6, fps: 24 },
  // On the ball
  { name: "pass1", mixamo: "Soccer Pass", contact: 0.47 },
  { name: "pass2", mixamo: "Kick Soccerball (1)", contact: 0.17 },
  { name: "pass3", mixamo: "Kick Soccerball", contact: 0.22 },
  { name: "chip", mixamo: "Chip", contact: 0.5 },
  { name: "shot", mixamo: "Strike Foward Jog", contact: 0.42 },
  { name: "penalty", mixamo: "Soccer Penalty Kick", contact: 0.77 },
  { name: "head1", mixamo: "Header", contact: 0.52 },
  { name: "head2", mixamo: "Soccer Header", from: 0.4, to: 2.0, contact: 1.2 },
  { name: "head3", mixamo: "Header Soccerball", contact: 0.88 },
  { name: "receive", mixamo: "Receive", contact: 0.6 },
  { name: "spin", mixamo: "Soccer Spin" },
  // Without it
  { name: "tackle", mixamo: "Soccer Tackle", contact: 0.44 },
  { name: "fall1", mixamo: "Soccer Tackle (2)" },
  { name: "fall2", mixamo: "Soccer Tackle (1)", from: 0.3 },
  // Goalkeepers
  { name: "dive", mixamo: "Goalkeeper Diving Save", contact: 1.0 },
  { name: "catch", mixamo: "Goalkeeper Catch (1)", contact: 0.5 },
  { name: "catchHigh", mixamo: "Goalkeeper Catch (2)", contact: 0.74 },
  { name: "scoop", mixamo: "Goalkeeper Scoop", contact: 0.72 },
  { name: "place", mixamo: "Goalkeeper Placing Ball", contact: 2.2 },
  { name: "dropKick", mixamo: "Goalkeeper Drop Kick", from: 0.8, contact: 2.12 },
];
