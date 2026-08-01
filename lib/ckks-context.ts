import { CKKS_PROFILE } from "./ckks-model";

type SealLike = {
  SchemeType: { ckks: unknown };
  SecurityLevel: { tc128: unknown };
  EncryptionParameters: (scheme: unknown) => {
    setPolyModulusDegree(value: number): void;
    setCoeffModulus(value: unknown): void;
    delete(): void;
  };
  CoeffModulus: {
    Create(degree: number, bits: Int32Array): unknown;
    MaxBitCount(degree: number, level: unknown): number;
  };
  Context: (
    parameters: unknown,
    expandModChain: boolean,
    securityLevel: unknown,
  ) => {
    parametersSet(): boolean;
    delete(): void;
  };
};

export function createVerifiedContext(seal: SealLike) {
  const parameters = seal.EncryptionParameters(seal.SchemeType.ckks);
  parameters.setPolyModulusDegree(CKKS_PROFILE.polyModulusDegree);
  parameters.setCoeffModulus(
    seal.CoeffModulus.Create(
      CKKS_PROFILE.polyModulusDegree,
      Int32Array.from(CKKS_PROFILE.coeffModulusBits),
    ),
  );

  const maximumBits = seal.CoeffModulus.MaxBitCount(
    CKKS_PROFILE.polyModulusDegree,
    seal.SecurityLevel.tc128,
  );
  const requestedBits = CKKS_PROFILE.coeffModulusBits.reduce(
    (sum, bits) => sum + bits,
    0,
  );
  if (requestedBits > maximumBits) {
    parameters.delete();
    throw new Error(
      `CKKS profile requires ${requestedBits} modulus bits, above the 128-bit security limit of ${maximumBits}.`,
    );
  }

  const context = seal.Context(parameters, true, seal.SecurityLevel.tc128);
  if (!context.parametersSet()) {
    context.delete();
    parameters.delete();
    throw new Error("Microsoft SEAL rejected the configured CKKS parameters.");
  }

  return { context, parameters, maximumBits, requestedBits };
}

