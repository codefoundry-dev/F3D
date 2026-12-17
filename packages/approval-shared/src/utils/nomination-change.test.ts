import { describeNominationChange } from './nomination-change';

const ama = { id: 'u1', name: 'Ama Boateng' };
const kojo = { id: 'u2', name: 'Kojo Owusu' };

describe('describeNominationChange (FOR-427)', () => {
  it.each([
    [{ from: ama, to: kojo }, 'From Ama Boateng to Kojo Owusu'],
    [{ from: null, to: kojo }, 'Kojo Owusu was asked to approve'],
    [{ from: ama, to: null }, 'Ama Boateng is no longer asked to approve'],
    [null, null],
  ])('describes %j', (metadata, detail) => {
    expect(describeNominationChange({ action: 'NOMINATED_APPROVER_CHANGED', metadata })).toEqual({
      label: 'Nominated approver changed',
      detail,
    });
  });

  it('ignores every other action', () => {
    expect(describeNominationChange({ action: 'PO_APPROVED', metadata: null })).toBeNull();
  });
});
