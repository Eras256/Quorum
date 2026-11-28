
import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();

describe("JuryEscrow Security Tests", function () {
  // ---------------------------------------------------------------------------
  // Test setup
  // ---------------------------------------------------------------------------

  /**
   * Deploys a fresh JuryEscrow contract for each test.
   *
   * Review period: 60 seconds
   * Voting period: 120 seconds
   *
   * Each test receives independent accounts and contract state.
   */
  async function setup() {
    const [
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
      outsider,
    ] = await ethers.getSigners();

    const escrow = await ethers.deployContract("JuryEscrow", [60, 120]);
    await escrow.waitForDeployment();

    return {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
      outsider,
    };
  }

  // ---------------------------------------------------------------------------
  // Deployment and job creation
  // ---------------------------------------------------------------------------

  it("deploys successfully", async function () {
    const { escrow } = await setup();

    expect(await escrow.jobCount()).to.equal(0n);
  });

  it("creates a job with two milestones", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount1 = ethers.parseEther("0.02");
    const amount2 = ethers.parseEther("0.03");
    const total = amount1 + amount2;

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount1, amount2],
      86400,
      "Security Test Job",
      { value: total }
    );

    expect(await escrow.jobCount()).to.equal(1n);
  });

  // ---------------------------------------------------------------------------
  // Juror registration and staking
  // ---------------------------------------------------------------------------

  it("allows three jurors to stake the minimum amount", async function () {
    const { escrow, juror1, juror2, juror3 } = await setup();

    const minimumStake = ethers.parseEther("0.02");

    await escrow.connect(juror1).joinJurors({ value: minimumStake });
    await escrow.connect(juror2).joinJurors({ value: minimumStake });
    await escrow.connect(juror3).joinJurors({ value: minimumStake });

    expect(await escrow.stake(juror1.address)).to.equal(minimumStake);
    expect(await escrow.stake(juror2.address)).to.equal(minimumStake);
    expect(await escrow.stake(juror3.address)).to.equal(minimumStake);
  });

  // ---------------------------------------------------------------------------
  // Dispute resolution and voting
  // ---------------------------------------------------------------------------

  it("prevents resolving a dispute before the voting deadline", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
      outsider,
    } = await setup();

    const amount = ethers.parseEther("0.02");
    const stake = ethers.parseEther("0.02");

    // Register three jurors.
    await escrow.connect(juror1).joinJurors({ value: stake });
    await escrow.connect(juror2).joinJurors({ value: stake });
    await escrow.connect(juror3).joinJurors({ value: stake });

    // Create a job and submit its first milestone.
    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Early Resolution Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    // Open a dispute.
    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // Identify the three jurors selected by the contract.
    const dispute = await escrow.getDispute(0, client.address);
    const jurors = dispute.jurors;

    const signers = [juror1, juror2, juror3];

    const selectedJurors = signers.filter((s) =>
      jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    );

    expect(selectedJurors.length).to.equal(3);

    // Two jurors vote for the client.
    await escrow.connect(selectedJurors[0]).vote(0, false);
    await escrow.connect(selectedJurors[1]).vote(0, false);

    // Resolution must remain blocked until the voting period ends.
    await expect(
      escrow.connect(outsider).resolve(0)
    ).to.be.revert(ethers);
  });

  it("does not carry votes from an earlier dispute into a new dispute", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
      outsider,
    } = await setup();

    const amount1 = ethers.parseEther("0.02");
    const amount2 = ethers.parseEther("0.03");
    const stake = ethers.parseEther("0.02");

    // Register three jurors.
    await escrow.connect(juror1).joinJurors({ value: stake });
    await escrow.connect(juror2).joinJurors({ value: stake });
    await escrow.connect(juror3).joinJurors({ value: stake });

    // Create a job with two milestones.
    await escrow.connect(client).createJob(
      freelancer.address,
      [amount1, amount2],
      86400,
      "Dispute Isolation Test",
      { value: amount1 + amount2 }
    );

    // Submit and dispute the first milestone.
    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // All three jurors vote for the client.
    await escrow.connect(juror1).vote(0, false);
    await escrow.connect(juror2).vote(0, false);
    await escrow.connect(juror3).vote(0, false);

    // Wait until the voting period ends.
    await networkHelpers.time.increase(121);

    // Resolve the first dispute.
    await escrow.connect(outsider).resolve(0);

    // Submit the second milestone and open a new dispute.
    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // The new dispute must start with zero votes.
    const newDispute = await escrow.getDispute(0, client.address);

    expect(newDispute.fVotes).to.equal(0n);
    expect(newDispute.cVotes).to.equal(0n);
  });

  it("rejects voting by an outsider", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
      outsider,
    } = await setup();

    const amount = ethers.parseEther("0.02");
    const stake = ethers.parseEther("0.02");

    // Register eligible jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    // Create a job and open a dispute.
    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Voting Access",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // An address outside the selected jury cannot vote.
    await expect(
      escrow.connect(outsider).vote(0, false)
    ).to.be.revert(ethers);
  });

  it("prevents a juror from voting twice", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
    } = await setup();

    const amount = ethers.parseEther("0.02");
    const stake = ethers.parseEther("0.02");

    // Register three jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Duplicate Vote",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // Find one of the selected jurors.
    const d = await escrow.getDispute(0, client.address);

    const selected = [juror1, juror2, juror3].find((s) =>
      d.jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    )!;

    // Cast the first vote.
    await escrow.connect(selected).vote(0, false);

    // A second vote from the same juror must fail.
    await expect(
      escrow.connect(selected).vote(0, true)
    ).to.be.revert(ethers);
  });

  it("rejects an incorrect dispute fee", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Wrong Fee",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    // The required dispute fee is 0.01 AVAX.
    await expect(
      escrow.connect(client).dispute(0, {
        value: ethers.parseEther("0.005"),
      })
    ).to.be.revert(ethers);
  });

  it("rewards winning jurors and penalizes losing and non-voting jurors", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
    } = await setup();

    const amount = ethers.parseEther("0.02");
    const stake = ethers.parseEther("0.02");

    // Register three jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Juror Reward Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // Identify the selected jurors.
    const d = await escrow.getDispute(0, client.address);

    const selected = [juror1, juror2, juror3].filter((s) =>
      d.jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    );

    expect(selected.length).to.equal(3);

    // Two jurors vote for the client; the third abstains.
    await escrow.connect(selected[0]).vote(0, false);
    await escrow.connect(selected[1]).vote(0, false);

    // Wait for voting to end and resolve the dispute.
    await networkHelpers.time.increase(121);
    await escrow.resolve(0);

    // The dispute fee and the abstaining juror's slash form the reward pool.
    const reward =
      ethers.parseEther("0.01") +
      ethers.parseEther("0.005");

    // The two winning jurors receive equal rewards.
    expect(await escrow.balance(selected[0].address)).to.equal(reward / 2n);
    expect(await escrow.balance(selected[1].address)).to.equal(reward / 2n);

    // Winning jurors retain their original stakes.
    expect(await escrow.stake(selected[0].address)).to.equal(stake);
    expect(await escrow.stake(selected[1].address)).to.equal(stake);

    // The abstaining juror loses 0.005 AVAX.
    expect(await escrow.stake(selected[2].address)).to.equal(
      stake - ethers.parseEther("0.005")
    );

    // All three jurors have completed their active cases.
    expect(await escrow.activeCases(selected[0].address)).to.equal(0n);
    expect(await escrow.activeCases(selected[1].address)).to.equal(0n);
    expect(await escrow.activeCases(selected[2].address)).to.equal(0n);
  });

  it("treats a single vote with two abstentions as a tie", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
    } = await setup();

    const stake = ethers.parseEther("0.02");
    const amount = ethers.parseEther("0.02");
    const fee = ethers.parseEther("0.01");

    // Register three jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      3600,
      "Tie Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);
    await escrow.connect(client).dispute(0, { value: fee });

    // Identify one selected juror.
    const d = await escrow.getDispute(0, client.address);

    const selected = [juror1, juror2, juror3].find((s) =>
      d.jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    )!;

    // Only one juror votes, so neither side can obtain a majority.
    await escrow.connect(selected).vote(0, true);

    await networkHelpers.time.increase(121);
    await escrow.resolve(0);

    // The client receives half the milestone and the dispute fee.
    expect(await escrow.balance(client.address)).to.equal(
      amount / 2n + fee
    );

    // The freelancer receives the other half.
    expect(await escrow.balance(freelancer.address)).to.equal(amount / 2n);
  });

  it("allows two agreeing jurors to determine the winner", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
    } = await setup();

    const stake = ethers.parseEther("0.02");
    const amount = ethers.parseEther("0.02");

    // Register three jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      3600,
      "Majority Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // Identify the selected jurors.
    const d = await escrow.getDispute(0, client.address);

    const selected = [juror1, juror2, juror3].filter((s) =>
      d.jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    );

    // Two jurors vote for the freelancer and one votes for the client.
    await escrow.connect(selected[0]).vote(0, true);
    await escrow.connect(selected[1]).vote(0, true);
    await escrow.connect(selected[2]).vote(0, false);

    await networkHelpers.time.increase(121);
    await escrow.resolve(0);

    // The freelancer receives the milestone minus the 1% protocol fee.
    expect(await escrow.balance(freelancer.address)).to.equal(
      amount - amount / 100n
    );
  });

  // ---------------------------------------------------------------------------
  // Job deadlines and milestone restrictions
  // ---------------------------------------------------------------------------

  it("prevents submission after the job deadline", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      60,
      "Deadline Test",
      { value: amount }
    );

    // Move blockchain time beyond the 60-second deadline.
    await networkHelpers.time.increase(61);

    await expect(
      escrow.connect(freelancer).submit(0)
    ).to.be.revert(ethers);
  });

  it("prevents force release before the review period ends", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Early Release",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    // The review period has not elapsed yet.
    await expect(
      escrow.connect(freelancer).forceRelease(0)
    ).to.be.revert(ethers);
  });

  it("allows the client to reclaim funds after the deadline", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      60,
      "Reclaim Test",
      { value: amount }
    );

    // Move blockchain time beyond the job deadline.
    await networkHelpers.time.increase(61);

    await escrow.connect(client).reclaim(0);

    expect(await escrow.balance(client.address)).to.equal(amount);
  });

  it("prevents the client from reclaiming funds after submission", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      60,
      "Submitted Job",
      { value: amount }
    );

    // The freelancer submits the milestone.
    await escrow.connect(freelancer).submit(0);

    await networkHelpers.time.increase(61);

    // Reclaiming is not allowed after submission.
    await expect(
      escrow.connect(client).reclaim(0)
    ).to.be.revert(ethers);
  });

  it("prevents further submission or approval after job completion", async function () {
    const { escrow, client, freelancer } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      3600,
      "Completed Job Test",
      { value: amount }
    );

    // Complete the only milestone.
    await escrow.connect(freelancer).submit(0);
    await escrow.connect(client).approve(0);

    // No further submission or approval should be possible.
    await expect(
      escrow.connect(freelancer).submit(0)
    ).to.be.revert(ethers);

    await expect(
      escrow.connect(client).approve(0)
    ).to.be.revert(ethers);
  });

  // ---------------------------------------------------------------------------
  // Access control
  // ---------------------------------------------------------------------------

  it("prevents outsiders from approving a milestone", async function () {
    const { escrow, client, freelancer, outsider } = await setup();

    const amount = ethers.parseEther("0.02");

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      86400,
      "Access Control Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    // Only the client can approve a milestone.
    await expect(
      escrow.connect(outsider).approve(0)
    ).to.be.revert(ethers);
  });

  it("prevents outsiders from collecting protocol fees", async function () {
    const { escrow, outsider } = await setup();

    // Only the contract owner can collect protocol fees.
    await expect(
      escrow.connect(outsider).collectFees()
    ).to.be.revert(ethers);
  });

  // ---------------------------------------------------------------------------
  // Constructor validation
  // ---------------------------------------------------------------------------

  it("rejects zero review or voting periods", async function () {
    await expect(
      ethers.deployContract("JuryEscrow", [0, 120])
    ).to.be.revert(ethers);

    await expect(
      ethers.deployContract("JuryEscrow", [60, 0])
    ).to.be.revert(ethers);
  });

  // ---------------------------------------------------------------------------
  // Contract accounting and solvency
  // ---------------------------------------------------------------------------

  it("maintains enough AVAX to cover all recorded liabilities after a dispute", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
    } = await setup();

    const stake = ethers.parseEther("0.02");
    const amount = ethers.parseEther("1");
    const disputeFee = ethers.parseEther("0.01");

    // Register three jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      3600,
      "Accounting Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: disputeFee,
    });

    // Identify the selected jurors.
    const d = await escrow.getDispute(0, client.address);

    const selected = [juror1, juror2, juror3].filter((s) =>
      d.jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    );

    // Two votes for the freelancer and one vote for the client.
    await escrow.connect(selected[0]).vote(0, true);
    await escrow.connect(selected[1]).vote(0, true);
    await escrow.connect(selected[2]).vote(0, false);

    await networkHelpers.time.increase(121);
    await escrow.resolve(0);

    // Read the contract's actual AVAX balance.
    const contractAddress = await escrow.getAddress();
    const contractFunds = await ethers.provider.getBalance(contractAddress);

    // Calculate all recorded liabilities.
    const treasury = await escrow.treasury();
    const users = [client, freelancer, juror1, juror2, juror3];

    let liabilities = treasury;

    for (const user of users) {
      liabilities += await escrow.balance(user.address);
      liabilities += await escrow.stake(user.address);
    }

    // Contract funds must cover all recorded liabilities.
    expect(contractFunds).to.be.greaterThanOrEqual(liabilities);
  });

  // ---------------------------------------------------------------------------
  // Withdrawals
  // ---------------------------------------------------------------------------

  it("allows jurors to withdraw their returned stake", async function () {
    const { escrow, juror1 } = await setup();

    const stake = ethers.parseEther("0.02");

    await escrow.connect(juror1).joinJurors({ value: stake });

    // Leaving the juror pool credits the stake to the internal balance.
    await escrow.connect(juror1).leaveJurors();

    expect(await escrow.balance(juror1.address)).to.equal(stake);

    // Withdraw the credited funds.
    await escrow.connect(juror1).withdraw();

    expect(await escrow.balance(juror1.address)).to.equal(0n);
  });

  it("prevents users from withdrawing twice", async function () {
    const { escrow, juror1 } = await setup();

    const stake = ethers.parseEther("0.02");

    await escrow.connect(juror1).joinJurors({ value: stake });
    await escrow.connect(juror1).leaveJurors();

    await escrow.connect(juror1).withdraw();

    // A second withdrawal must fail because the balance is zero.
    await expect(
      escrow.connect(juror1).withdraw()
    ).to.be.revert(ethers);
  });

  it("rejects withdrawals when the user has no balance", async function () {
    const { escrow, outsider } = await setup();

    await expect(
      escrow.connect(outsider).withdraw()
    ).to.be.revert(ethers);
  });

  // ---------------------------------------------------------------------------
  // Juror restrictions
  // ---------------------------------------------------------------------------

  it("prevents jurors from leaving while they have an active dispute", async function () {
    const {
      escrow,
      client,
      freelancer,
      juror1,
      juror2,
      juror3,
    } = await setup();

    const stake = ethers.parseEther("0.02");
    const amount = ethers.parseEther("0.02");

    // Register three jurors.
    for (const juror of [juror1, juror2, juror3]) {
      await escrow.connect(juror).joinJurors({ value: stake });
    }

    await escrow.connect(client).createJob(
      freelancer.address,
      [amount],
      3600,
      "Active Dispute Test",
      { value: amount }
    );

    await escrow.connect(freelancer).submit(0);

    await escrow.connect(client).dispute(0, {
      value: ethers.parseEther("0.01"),
    });

    // Identify the selected jurors.
    const d = await escrow.getDispute(0, client.address);

    const selected = [juror1, juror2, juror3].filter((s) =>
      d.jurors.some(
        (j: string) => j.toLowerCase() === s.address.toLowerCase()
      )
    );

    // A selected juror cannot leave before the dispute is resolved.
    await expect(
      escrow.connect(selected[0]).leaveJurors()
    ).to.be.revert(ethers);
  });
});
