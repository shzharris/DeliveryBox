import {
  PENALTY_BROKEN_FRAGILE,
  PENALTY_BROKEN_NORMAL,
  PENALTY_REMAINING,
  SCORE_BASE_PER_BOX
} from '../core/constants';
import { ParcelBox } from '../entities/ParcelBox';

export interface SettlementReport {
  totalBoxes: number;
  loadedIntact: number;
  brokenNormal: number;
  brokenFragile: number;
  pinchedByDoor: number;
  remainingGround: number;
  maxScore: number;
  finalScore: number;
  grade: 'S' | 'A' | 'B' | 'C';
  title: string;
  comment: string;
}

export class ScoreSystem {
  /**
   * Evaluates doorway pinching and computes final score per GDD 6.1 & 10.4.
   * Note: A box that is already broken (even if on the ground) counts ONLY once as broken.
   */
  public static settle(parcels: ParcelBox[]): SettlementReport {
    const totalBoxes = parcels.length;
    let loadedIntact = 0;
    let brokenNormal = 0;
    let brokenFragile = 0;
    let pinchedByDoor = 0;
    let remainingGround = 0;

    for (const p of parcels) {
      const zone = p.getZone();

      // Any box straddling the doorway plane is crushed by the slamming tailgate!
      if (zone === 'doorway') {
        if (p.damageState !== 'broken') {
          p.forceBreakByDoor();
        }
        pinchedByDoor++;
      }

      if (p.damageState === 'broken') {
        if (p.category === 'fragile') {
          brokenFragile++;
        } else {
          brokenNormal++;
        }
      } else if (zone === 'ground') {
        remainingGround++;
      } else {
        loadedIntact++;
      }
    }

    const totalBroken = brokenNormal + brokenFragile;
    const maxScore = totalBoxes * SCORE_BASE_PER_BOX;
    const rawScore =
      maxScore -
      brokenNormal * PENALTY_BROKEN_NORMAL -
      brokenFragile * PENALTY_BROKEN_FRAGILE -
      remainingGround * PENALTY_REMAINING;
    const finalScore = Math.max(0, Math.round(rawScore));

    let grade: 'S' | 'A' | 'B' | 'C';
    let title: string;
    let comment: string;

    if (remainingGround === 0 && totalBroken <= 1) {
      grade = 'S';
      title = '空间魔术师';
      comment = '90% 爆舱货量严丝合缝全塞进去了，客户好评如潮！';
    } else if (remainingGround <= 1 && totalBroken <= 4) {
      grade = 'A';
      title = '金牌装车王';
      comment = '手脚麻利，少量折损完全在快递站容忍范围内！';
    } else if (
      (remainingGround === 0 && totalBroken <= 8) ||
      (remainingGround <= 4 && totalBroken <= 4) ||
      finalScore >= maxScore * 0.45
    ) {
      grade = 'B';
      title = '大力出奇迹';
      comment = '虽然踹得有点狠（或落下了几件），好歹勉强发车了。';
    } else {
      grade = 'C';
      title = '暴力分拣员';
      comment = '车里一片狼藉、地上还剩一堆，投诉电话已经被打爆！';
    }

    return {
      totalBoxes,
      loadedIntact,
      brokenNormal,
      brokenFragile,
      pinchedByDoor,
      remainingGround,
      maxScore,
      finalScore,
      grade,
      title,
      comment
    };
  }
}
