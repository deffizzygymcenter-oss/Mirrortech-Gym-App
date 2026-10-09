export const JOHN_LOCAL_FACE_EMPLOYEE_NO = "MBR15769";
export const JOHN_LOCAL_FACE_TERMINAL_HOST = "192.168.0.118";

export interface JohnLocalFaceDevice {
  id: string;
  name: string;
  host: string;
  port: number;
  protocol: "http" | "https";
  username: string;
  password: string;
}

export class JohnLocalFacePushError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "JohnLocalFacePushError";
  }
}

export function selectJohnLocalFaceTarget<T extends JohnLocalFaceDevice>(devices: T[]): T {
  const targets = devices.filter(
    (device) =>
      device.host.trim() === JOHN_LOCAL_FACE_TERMINAL_HOST &&
      device.protocol === "http",
  );

  if (targets.length !== 1) {
    throw new JohnLocalFacePushError(
      409,
      targets.length === 0
        ? `No local HTTP terminal is configured at ${JOHN_LOCAL_FACE_TERMINAL_HOST}.`
        : `More than one local terminal resolves to ${JOHN_LOCAL_FACE_TERMINAL_HOST}; no face was pushed.`,
    );
  }

  return targets[0];
}

export async function pushJohnProfileFaceOnly<T>(input: {
  employeeNo: string;
  memberName: string;
  profilePhotoUrl: string | null | undefined;
  terminal: JohnLocalFaceDevice;
  loadProfilePhoto: (photoUrl: string) => Promise<string | undefined>;
  uploadFace: (
    employeeNo: string,
    photoBase64: string,
    memberName: string,
  ) => Promise<T>;
}): Promise<T> {
  if (input.employeeNo !== JOHN_LOCAL_FACE_EMPLOYEE_NO) {
    throw new JohnLocalFacePushError(403, "This local face action is limited to John (MBR15769).");
  }
  if (
    input.terminal.host.trim() !== JOHN_LOCAL_FACE_TERMINAL_HOST ||
    input.terminal.protocol !== "http"
  ) {
    throw new JohnLocalFacePushError(
      409,
      `This action is limited to the local HTTP terminal at ${JOHN_LOCAL_FACE_TERMINAL_HOST}.`,
    );
  }

  const photoUrl = input.profilePhotoUrl?.trim();
  if (!photoUrl) {
    throw new JohnLocalFacePushError(
      422,
      "John has no saved profile photo; no terminal changes were made.",
    );
  }

  const photoBase64 = await input.loadProfilePhoto(photoUrl);
  if (!photoBase64) {
    throw new JohnLocalFacePushError(
      502,
      "John’s saved profile photo could not be loaded; no terminal changes were made.",
    );
  }

  return input.uploadFace(input.employeeNo, photoBase64, input.memberName);
}
