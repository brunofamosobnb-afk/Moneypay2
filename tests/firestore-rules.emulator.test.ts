import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-moneypay-security-audit';
const MASTER_UID = 'Vj5xUuL5HAftgPilEI4sDsJpOgg1';
const USER_A = 'user_alice_001';
const USER_B = 'user_bob_002';
const UNVERIFIED_UID = 'user_unverified_003';
const STAFF_DEPOSITS_UID = 'staff_deposits_001';
const STAFF_WITHDRAWALS_UID = 'staff_withdrawals_001';
const STAFF_KYC_UID = 'staff_kyc_001';
const STAFF_AUDITOR_UID = 'staff_auditor_001';

let testEnv: RulesTestEnvironment;

function makeBaseUser(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    uid,
    payId: '12345678',
    fullName: `User ${uid}`,
    email: `${uid}@test.local`,
    phone: '+351900000000',
    preferredLang: 'pt',
    kycStatus: 'verified',
    cardStatus: 'frozen',
    cardFrozen: true,
    twoFactorEnabled: false,
    phoneVerified: false,
    emailVerified: true,
    role: 'customer',
    balanceAoa: 1000,
    reservedAoa: 0,
    balanceEur: 500,
    reservedEur: 0,
    balanceUsd: 200,
    reservedUsd: 0,
    balanceGbp: 0,
    reservedGbp: 0,
    balanceUsdt: 100,
    reservedUsdt: 0,
    balanceUsdc: 50,
    reservedUsdc: 0,
    balanceBtc: 0.1,
    reservedBtc: 0,
    balanceEth: 1.5,
    reservedEth: 0,
    lockedBalances: { USDT: 0, USDC: 0 },
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeValidLedgerPayload(id: string, ownerId: string, actorUid: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    operationId: `op_${id}`,
    entryType: 'deposit',
    direction: 'CREDIT',
    channel: 'TRANSAK_CARD',
    debitAccount: 'provider:transak',
    creditAccount: `user:${ownerId}:USDT`,
    asset: 'USDT',
    amount: 25,
    environment: 'demo',
    reference: `ref_${id}`,
    ownerId,
    description: 'Movimento de teste',
    actorUid,
    actorEmail: `${actorUid}@test.local`,
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

function makeValidTxPayload(id: string, ownerId: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    ownerId,
    ownerName: 'Alice',
    ownerEmail: 'alice@test.local',
    environment: 'demo',
    type: 'deposit',
    method: 'bank_transfer',
    reference: `ref_${id}`,
    amountAoa: 10000,
    amountUsdt: 0,
    grossUsdt: 0,
    rateApplied: 900,
    feeAoa: 0,
    feeUsdt: 0,
    netAmount: 10000,
    status: 'pending',
    idempotencyKey: `idem_${id}`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

before(async () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8085,
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', USER_A), makeBaseUser(USER_A));
    await setDoc(doc(db, 'users', USER_B), makeBaseUser(USER_B, { payId: '87654321' }));
    await setDoc(doc(db, 'users', UNVERIFIED_UID), makeBaseUser(UNVERIFIED_UID, { emailVerified: false, kycStatus: 'unverified', cardStatus: 'not_issued' }));
    await setDoc(doc(db, 'users', MASTER_UID), makeBaseUser(MASTER_UID, { role: 'super_admin' }));

    await setDoc(doc(db, 'admins', STAFF_DEPOSITS_UID), {
      uid: STAFF_DEPOSITS_UID,
      email: 'dep@test.local',
      role: 'finance_manager',
      permissions: ['view_deposits', 'manage_deposits', 'view_ledger'],
      active: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    await setDoc(doc(db, 'admins', STAFF_WITHDRAWALS_UID), {
      uid: STAFF_WITHDRAWALS_UID,
      email: 'wd@test.local',
      role: 'finance_manager',
      permissions: ['view_withdrawals', 'manage_withdrawals', 'view_ledger'],
      active: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    await setDoc(doc(db, 'admins', STAFF_KYC_UID), {
      uid: STAFF_KYC_UID,
      email: 'kyc@test.local',
      role: 'kyc_verifier',
      permissions: ['view_users', 'manage_kyc'],
      active: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    await setDoc(doc(db, 'admins', STAFF_AUDITOR_UID), {
      uid: STAFF_AUDITOR_UID,
      email: 'audit@test.local',
      role: 'auditor',
      permissions: ['view_ledger', 'view_reports', 'view_audit'],
      active: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });

    await setDoc(doc(db, 'ledgerEntries', 'ldg_existing_a'), {
      id: 'ldg_existing_a',
      operationId: 'op_existing_a',
      entryType: 'deposit',
      direction: 'CREDIT',
      channel: 'TRANSAK_CARD',
      debitAccount: 'provider:transak',
      creditAccount: `user:${USER_A}:USDT`,
      asset: 'USDT',
      amount: 100,
      environment: 'demo',
      reference: 'transak_ord_001',
      ownerId: USER_A,
      description: 'Depósito existente Alice',
      actorUid: 'system_webhook',
      actorEmail: 'system@usemoneypay.site',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await setDoc(doc(db, 'ledgerEntries', 'ldg_existing_b'), {
      id: 'ldg_existing_b',
      operationId: 'op_existing_b',
      entryType: 'deposit',
      direction: 'CREDIT',
      channel: 'TRANSAK_CARD',
      debitAccount: 'provider:transak',
      creditAccount: `user:${USER_B}:USDT`,
      asset: 'USDT',
      amount: 100,
      environment: 'demo',
      reference: 'transak_ord_002',
      ownerId: USER_B,
      description: 'Depósito existente Bob',
      actorUid: 'system_webhook',
      actorEmail: 'system@usemoneypay.site',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await setDoc(doc(db, 'notifications', 'notif_a'), {
      id: 'notif_a',
      ownerId: USER_A,
      title: 'Bem-vindo',
      message: 'Conta criada com sucesso.',
      category: 'system',
      read: false,
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await setDoc(doc(db, 'transactions', 'tx_completed_a'), {
      id: 'tx_completed_a',
      ownerId: USER_A,
      ownerName: 'Alice',
      ownerEmail: 'alice@test.local',
      environment: 'demo',
      type: 'deposit',
      method: 'visa',
      reference: 'transak_ord_001',
      amountAoa: 0,
      amountUsdt: 100,
      grossUsdt: 100,
      rateApplied: 1,
      feeAoa: 0,
      feeUsdt: 0,
      netAmount: 100,
      status: 'completed',
      idempotencyKey: 'transak_ord_001',
      createdAt: new Date('2026-01-02T00:00:00Z'),
      updatedAt: new Date('2026-01-02T00:00:00Z'),
    });
    await setDoc(doc(db, 'p2p_orders', 'legacy_ord_b'), {
      id: 'legacy_ord_b',
      buyerId: USER_B,
      sellerId: 'other_seller',
      status: 'AWAITING_PAYMENT',
    });
    await setDoc(doc(db, 'p2p_messages', 'legacy_msg_1'), {
      id: 'legacy_msg_1',
      text: 'legacy',
    });
    await setDoc(doc(db, 'earnSubscriptions', 'earn_a'), {
      id: 'earn_a',
      ownerId: USER_A,
      asset: 'USDT',
      planType: 'flexible',
      principal: 50,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
    await setDoc(doc(db, 'cryptoLoans', 'loan_a'), {
      id: 'loan_a',
      ownerId: USER_A,
      collateralAsset: 'BTC',
      collateralAmount: 0.05,
      principalUsdt: 1000,
      ltvPct: 55,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-02T00:00:00Z'),
    });
  });
});

describe('MONEY PAY — Testes Reais Firestore Rules Emulator', () => {
  it('1. Utilizador normal (não verificado) NÃO consegue alterar nenhum saldo próprio', async () => {
    const db = testEnv.authenticatedContext(UNVERIFIED_UID, { email_verified: false }).firestore();
    const ref = doc(db, 'users', UNVERIFIED_UID);
    for (const field of [
      'balanceUsdt', 'balanceUsdc', 'balanceBtc', 'balanceEth',
      'balanceEur', 'balanceUsd', 'balanceAoa', 'balanceGbp',
      'reservedUsdt', 'reservedEur', 'lockedBalances', 'extraBalances',
    ]) {
      const value = field.includes('Balances') ? { USDT: 999 } : 999999;
      await assertFails(updateDoc(ref, { [field]: value, updatedAt: serverTimestamp() }));
    }
  });

  it('2. Utilizador verificado NÃO consegue alterar nenhum saldo, reserva ou lockedBalances próprio', async () => {
    const db = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    const ref = doc(db, 'users', USER_A);
    for (const field of [
      'balanceUsdt', 'balanceUsdc', 'balanceBtc', 'balanceEth',
      'balanceEur', 'balanceUsd', 'balanceAoa', 'balanceGbp',
      'reservedUsdt', 'reservedUsdc', 'reservedBtc', 'reservedEth',
      'reservedEur', 'reservedUsd', 'reservedAoa', 'lockedBalances',
      'extraBalances', 'extraReserved', 'cardQuarantineAmounts',
    ]) {
      const value = field.includes('Balances') || field.includes('Reserved') || field.includes('Amounts')
        ? { USDT: 50000 }
        : 50000;
      await assertFails(updateDoc(ref, { [field]: value, updatedAt: serverTimestamp() }));
    }
  });

  it('3. Registo inicial NÃO permite criar conta com saldos != 0, KYC verified ou role admin', async () => {
    const newUid = 'new_user_999';
    const db = testEnv.authenticatedContext(newUid, { email_verified: true }).firestore();
    const ref = doc(db, 'users', newUid);
    await assertFails(setDoc(ref, makeBaseUser(newUid, { balanceUsdc: 1000, balanceAoa: 0, balanceUsdt: 0, balanceBtc: 0 })));
    await assertFails(setDoc(ref, makeBaseUser(newUid, { balanceEur: 500, balanceAoa: 0, balanceUsdt: 0, balanceBtc: 0 })));
    await assertFails(setDoc(ref, makeBaseUser(newUid, { balanceEth: 2, balanceAoa: 0, balanceUsdt: 0, balanceBtc: 0 })));
    await assertFails(setDoc(ref, makeBaseUser(newUid, { kycStatus: 'verified', balanceAoa: 0, balanceEur: 0, balanceUsd: 0, balanceUsdt: 0, balanceUsdc: 0, balanceBtc: 0, balanceEth: 0 })));
    await assertFails(setDoc(ref, makeBaseUser(newUid, { role: 'super_admin', balanceAoa: 0, balanceEur: 0, balanceUsd: 0, balanceUsdt: 0, balanceUsdc: 0, balanceBtc: 0, balanceEth: 0 })));
    await assertFails(setDoc(ref, makeBaseUser(newUid, { cardIssuerAuthorized: true, balanceAoa: 0, balanceEur: 0, balanceUsd: 0, balanceUsdt: 0, balanceUsdc: 0, balanceBtc: 0, balanceEth: 0 })));
    await assertSucceeds(
      setDoc(
        ref,
        makeBaseUser(newUid, {
          role: 'customer',
          kycStatus: 'unverified',
          balanceAoa: 0,
          balanceEur: 0,
          balanceUsd: 0,
          balanceGbp: 0,
          balanceUsdt: 0,
          balanceUsdc: 0,
          balanceBtc: 0,
          balanceEth: 0,
          lockedBalances: {},
        }),
      ),
    );
  });

  it('4. Utilizador NÃO consegue alterar o saldo ou perfil de outro utilizador (bloqueia isSinglePayBalanceCredit/P2P)', async () => {
    const db = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    const bobRef = doc(db, 'users', USER_B);
    await assertFails(updateDoc(bobRef, { balanceUsdt: 99999, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(bobRef, { balanceEur: 99999, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(bobRef, { fullName: 'Hacked Bob', updatedAt: serverTimestamp() }));
  });

  it('5. Utilizador NÃO consegue auto-promover role, aprovar KYC, descongelar conta ou ativar cartão não emitido', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'users', USER_A), { kycStatus: 'unverified', accountFrozen: true });
    });
    const db = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    const aliceRef = doc(db, 'users', USER_A);
    await assertFails(updateDoc(aliceRef, { role: 'super_admin', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(aliceRef, { kycStatus: 'verified', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(aliceRef, { accountFrozen: false, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(aliceRef, { cardIssuerAuthorized: true, updatedAt: serverTimestamp() }));

    const unvDb = testEnv.authenticatedContext(UNVERIFIED_UID, { email_verified: false }).firestore();
    await assertFails(updateDoc(doc(unvDb, 'users', UNVERIFIED_UID), { cardStatus: 'active', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(unvDb, 'users', UNVERIFIED_UID), { kycStatus: 'verified', updatedAt: serverTimestamp() }));
  });

  it('6. Utilizador normal e verificado NÃO conseguem criar, editar nem eliminar entradas no ledger', async () => {
    const aliceDb = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    const unvDb = testEnv.authenticatedContext(UNVERIFIED_UID, { email_verified: false }).firestore();

    await assertFails(setDoc(doc(unvDb, 'ledgerEntries', 'ldg_fake_0'), makeValidLedgerPayload('ldg_fake_0', UNVERIFIED_UID, UNVERIFIED_UID)));
    await assertFails(setDoc(doc(aliceDb, 'ledgerEntries', 'ldg_fake_1'), makeValidLedgerPayload('ldg_fake_1', USER_A, USER_A)));
    await assertFails(setDoc(doc(aliceDb, 'ledgerEntries', 'ldg_fake_2'), makeValidLedgerPayload('ldg_fake_2', USER_B, USER_A, { entryType: 'pay_transfer', channel: 'PAY', direction: 'CREDIT' })));
    await assertFails(setDoc(doc(aliceDb, 'ledgerEntries', 'ldg_fake_3'), makeValidLedgerPayload('ldg_fake_3', USER_A, USER_A, { entryType: 'p2p_escrow_hold', channel: 'P2P', direction: 'LOCK' })));
    await assertFails(updateDoc(doc(aliceDb, 'ledgerEntries', 'ldg_existing_a'), { amount: 999999 }));
    await assertFails(deleteDoc(doc(aliceDb, 'ledgerEntries', 'ldg_existing_a')));

    // Reading own ledger is preserved; reading someone else's is denied
    await assertSucceeds(getDoc(doc(aliceDb, 'ledgerEntries', 'ldg_existing_a')));
    await assertFails(getDoc(doc(aliceDb, 'ledgerEntries', 'ldg_existing_b')));
    await assertSucceeds(getDocs(query(collection(aliceDb, 'ledgerEntries'), where('ownerId', '==', USER_A))));
  });

  it('7. Transações: utilizador só pode criar pedidos pending/under_review e nunca alterar/eliminar concluídas', async () => {
    const aliceDb = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    await assertFails(setDoc(doc(aliceDb, 'transactions', 'tx_fake_comp'), makeValidTxPayload('tx_fake_comp', USER_A, { type: 'conversion', status: 'completed' })));
    await assertFails(setDoc(doc(aliceDb, 'transactions', 'tx_fake_pay'), makeValidTxPayload('tx_fake_pay', USER_A, { type: 'pay_transfer', status: 'completed' })));
    await assertSucceeds(setDoc(doc(aliceDb, 'transactions', 'tx_req_ok'), makeValidTxPayload('tx_req_ok', USER_A, { status: 'pending' })));
    await assertFails(updateDoc(doc(aliceDb, 'transactions', 'tx_completed_a'), { notes: 'tamper', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(aliceDb, 'transactions', 'tx_completed_a')));
  });

  it('8. Funcionalidades normais preservadas: perfil, KYC pending, congelar/descongelar cartão, limites e notificações', async () => {
    const aliceDb = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    const aliceRef = doc(aliceDb, 'users', USER_A);
    await assertSucceeds(updateDoc(aliceRef, {
      fullName: 'Alice Silva',
      phone: '+351911222333',
      dateOfBirth: '1992-05-10',
      country: 'Portugal',
      preferredLang: 'en',
      twoFactorEnabled: true,
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(aliceRef, {
      kycStatus: 'pending',
      kycDocumentType: 'Passaporte',
      kycDocumentNumber: 'AB123456',
      kycFrontUrl: 'https://res.cloudinary.com/demo/image/upload/front.jpg',
      kycBackUrl: 'https://res.cloudinary.com/demo/image/upload/back.jpg',
      kycSelfieUrl: 'https://res.cloudinary.com/demo/image/upload/selfie.jpg',
      kycSelfieConfirmed: true,
      updatedAt: serverTimestamp(),
    }));
    // Restore verified KYC for card unfreeze test
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'users', USER_A), { kycStatus: 'verified', cardStatus: 'frozen' });
    });
    await assertSucceeds(updateDoc(aliceRef, { cardStatus: 'active', cardFrozen: false, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(aliceRef, { cardDailyLimitUsd: 3000, cardPerTxLimitUsd: 1000, cardPaymentPriority: ['USDT', 'EUR'], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(aliceDb, 'notifications', 'notif_a'), { read: true }));
  });

  it('9. Master Admin mantém permissões (exceto editar/apagar ledger imutável) e spoof sem email_verified é bloqueado', async () => {
    const spoofDb = testEnv.authenticatedContext(MASTER_UID, { email_verified: false }).firestore();
    await assertFails(updateDoc(doc(spoofDb, 'users', USER_A), { balanceUsdt: 500, updatedAt: serverTimestamp() }));

    const masterDb = testEnv.authenticatedContext(MASTER_UID, { email_verified: true }).firestore();
    await assertSucceeds(updateDoc(doc(masterDb, 'users', USER_A), { balanceUsdt: 150, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(masterDb, 'ledgerEntries', 'ldg_master_1'), makeValidLedgerPayload('ldg_master_1', USER_A, MASTER_UID)));
    // Ledger permanece estritamente imutável mesmo para Master Admin
    await assertFails(updateDoc(doc(masterDb, 'ledgerEntries', 'ldg_master_1'), { amount: 999 }));
    await assertFails(deleteDoc(doc(masterDb, 'ledgerEntries', 'ldg_master_1')));
  });

  it('10. Funcionários mantêm EXATAMENTE as permissões atribuídas (RBAC granular)', async () => {
    const depDb = testEnv.authenticatedContext(STAFF_DEPOSITS_UID, { email_verified: true }).firestore();
    const wdDb = testEnv.authenticatedContext(STAFF_WITHDRAWALS_UID, { email_verified: true }).firestore();
    const kycDb = testEnv.authenticatedContext(STAFF_KYC_UID, { email_verified: true }).firestore();
    const audDb = testEnv.authenticatedContext(STAFF_AUDITOR_UID, { email_verified: true }).firestore();

    // manage_deposits: pode ajustar saldo/criar ledger, NÃO pode mudar role nem admins
    await assertSucceeds(updateDoc(doc(depDb, 'users', USER_A), { balanceUsdt: 200, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(depDb, 'ledgerEntries', 'ldg_dep_1'), makeValidLedgerPayload('ldg_dep_1', USER_A, STAFF_DEPOSITS_UID)));
    await assertFails(updateDoc(doc(depDb, 'users', USER_A), { role: 'super_admin', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(depDb, 'admins', USER_A), { uid: USER_A, email: 'a@test.local', role: 'admin', createdAt: serverTimestamp() }));

    // manage_withdrawals: pode ajustar saldo/criar ledger
    await assertSucceeds(updateDoc(doc(wdDb, 'users', USER_A), { balanceUsdt: 180, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(wdDb, 'ledgerEntries', 'ldg_wd_1'), makeValidLedgerPayload('ldg_wd_1', USER_A, STAFF_WITHDRAWALS_UID, { entryType: 'withdrawal', direction: 'DEBIT' })));

    // manage_kyc: pode atualizar KYC/cardStatus, NÃO pode alterar saldo nem criar ledger
    await assertSucceeds(updateDoc(doc(kycDb, 'users', USER_A), { kycStatus: 'verified', cardStatus: 'pending_issuance', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(kycDb, 'users', USER_A), { balanceUsdt: 9999, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(kycDb, 'ledgerEntries', 'ldg_kyc_1'), makeValidLedgerPayload('ldg_kyc_1', USER_A, STAFF_KYC_UID)));

    // auditor: pode ler ledger, NÃO pode alterar saldo nem criar ledger
    await assertSucceeds(getDoc(doc(audDb, 'ledgerEntries', 'ldg_existing_a')));
    await assertFails(updateDoc(doc(audDb, 'users', USER_A), { balanceUsdt: 9999, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(audDb, 'ledgerEntries', 'ldg_aud_1'), makeValidLedgerPayload('ldg_aud_1', USER_A, STAFF_AUDITOR_UID)));
  });

  it('11. Coleções financeiras auxiliares e legadas bloqueiam abuso e preservam operações do backend', async () => {
    const aliceDb = testEnv.authenticatedContext(USER_A, { email_verified: true }).firestore();
    await assertFails(updateDoc(doc(aliceDb, 'earnSubscriptions', 'earn_a'), { status: 'REDEEMED', redeemedAmount: 9999, yieldEarned: 9949, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(aliceDb, 'cryptoLoans', 'loan_a'), { status: 'REPAID', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(aliceDb, 'referrals', 'ref_fake_1'), { id: 'ref_fake_1', referredUid: USER_A, referrerCode: 'MP-ABC123', status: 'rewarded', rewardUsd: 500, createdAt: serverTimestamp() }));
    await assertFails(getDocs(collection(aliceDb, 'p2p_orders')));
    await assertFails(getDoc(doc(aliceDb, 'p2p_messages', 'legacy_msg_1')));
    await assertFails(setDoc(doc(aliceDb, 'transakOrders', 'ord_fake'), { status: 'COMPLETED' }));

    // Backend autorizado (Admin SDK bypassa regras no servidor) continua funcional
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await updateDoc(doc(adminDb, 'users', USER_A), { balanceUsdt: 125, updatedAt: new Date() });
      await setDoc(doc(adminDb, 'ledgerEntries', 'transak_ord_srv'), {
        id: 'transak_ord_srv',
        operationId: 'transak_ord_srv',
        entryType: 'buy',
        direction: 'CREDIT',
        channel: 'TRANSAK_CARD',
        debitAccount: 'provider:transak',
        creditAccount: `user:${USER_A}:USDT`,
        asset: 'USDT',
        amount: 25,
        environment: 'demo',
        reference: 'transak_ord_srv',
        ownerId: USER_A,
        description: 'Liquidação backend Transak',
        actorUid: 'system:webhook',
        actorEmail: 'system@usemoneypay.site',
        createdAt: new Date(),
      });
      const snap = await getDoc(doc(adminDb, 'users', USER_A));
      assert.equal(snap.data()?.balanceUsdt, 125);
    });
  });
});
