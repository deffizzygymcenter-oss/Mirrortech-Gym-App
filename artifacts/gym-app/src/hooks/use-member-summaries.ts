import {
  getListMembersQueryKey,
  useListMemberSummaries,
} from "@workspace/api-client-react";

export const getMemberSummariesQueryKey = () =>
  [...getListMembersQueryKey(), "summary"] as const;

interface MemberSummaryQueryOptions {
  staleTime?: number;
  refetchInterval?: number | false;
}

export function useMemberSummaries({
  staleTime = 5 * 60_000,
  refetchInterval,
}: MemberSummaryQueryOptions = {}) {
  return useListMemberSummaries({
    query: {
      queryKey: getMemberSummariesQueryKey(),
      staleTime,
      ...(refetchInterval === undefined ? {} : { refetchInterval }),
    },
  });
}
