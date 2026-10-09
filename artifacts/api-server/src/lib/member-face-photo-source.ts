export type MemberFacePhotoSource = "request" | "cache" | "member-profile";

export interface MemberFacePhotoCandidates {
  requestPhoto?: string;
  cachedPhoto?: string;
  profilePhoto?: string;
  preferredSource?: "member-profile";
}

export interface SelectedMemberFacePhoto {
  photoBase64: string;
  source: MemberFacePhotoSource;
}

export function selectMemberFacePhoto(
  candidates: MemberFacePhotoCandidates,
): SelectedMemberFacePhoto | null {
  if (candidates.preferredSource === "member-profile") {
    return candidates.profilePhoto
      ? { photoBase64: candidates.profilePhoto, source: "member-profile" }
      : null;
  }

  if (candidates.requestPhoto) {
    return { photoBase64: candidates.requestPhoto, source: "request" };
  }
  if (candidates.cachedPhoto) {
    return { photoBase64: candidates.cachedPhoto, source: "cache" };
  }
  if (candidates.profilePhoto) {
    return { photoBase64: candidates.profilePhoto, source: "member-profile" };
  }
  return null;
}
