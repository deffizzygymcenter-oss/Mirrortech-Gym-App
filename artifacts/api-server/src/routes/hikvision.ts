      result = await client.deleteAllFingerprints(paramStr(req.params.employeeNo));
    }
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/faces", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fdid = (req.query.fdid as string) || "1";
    const result = await client.searchFaces(
      (req.query.employeeNo as string) || "",
      fdid,
    );
    const records =
      (result.data?.FaceDataRecord as unknown[]) ||
      (result.data?.FaceInfo as unknown[]) ||
      [];
    res.json({
      records: Array.isArray(records) ? records : [records],
      total: Array.isArray(records) ? records.length : 1,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.delete("/hik/devices/:id/faces/:employeeNo", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fdid = (req.query.fdid as string) || "1";
    const result = await client.deleteFace(paramStr(req.params.employeeNo), fdid);
    res.json({ success: result.status === 200, result: result.data });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/faces/libraries", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.getFaceLibraries();
    res.json({ data: result.data, raw: result.raw });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/hik/devices/:id/fingerprints/capabilities", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const result = await client.getBiometricCapabilities();
    res.json({
      supported: result.status === 200,
      data: result.data,
      raw: result.raw,
    });
  } catch (err) {
    res.json({ supported: false, error: (err as Error).message });
  }
});

/* ── User provisioning ─────────────────────────────────────────────────────── */

router.post("/hik/devices/:id/users", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const { employeeNo, name, startDate, endDate } = req.body;
    if (!employeeNo || !name) {
      return void res.status(400).json({ error: "employeeNo and name are required" });
    }
    const result = await client.createUser({ employeeNo, name, startDate, endDate });
    res.json({ success: result.status === 200, result: result.data, raw: result.raw });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Face photo upload — supports JSON body OR multipart/form-data ─────────── */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const multerSingle = upload.single("photo") as any;

router.post("/hik/devices/:id/faces", async (req: Request, res: Response, next) => {
  if (req.is("multipart/form-data")) {
    multerSingle(req, res, next);
  } else {
    next();
  }
}, async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const fdid = (req.body?.fdid as string | undefined) || "1";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const multerFile = (req as any).file as { buffer: Buffer } | undefined;
    let employeeNo: string;
    let photoBase64: string;

    if (multerFile) {
      employeeNo = (req.body?.employeeNo as string | undefined) || "";
      photoBase64 = multerFile.buffer.toString("base64");
    } else {
      ({ employeeNo, photoBase64 } = req.body as { employeeNo: string; photoBase64: string });
    }

    if (!employeeNo || !photoBase64) {
      return void res.status(400).json({ error: "employeeNo and photo (base64 or file) are required" });
    }
    const members = await readAllMembers();
    const member = members.find((m) => m.employeeNo === employeeNo) as
      | Record<string, string>
      | undefined;
    const result = await client.uploadFaceBase64(employeeNo, photoBase64, fdid, member?.name);
    res.json({ success: result.status === 200, result: result.data, raw: result.raw });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Bulk member sync to all devices ──────────────────────────────────────── */

router.post("/hik/members/:memberId/sync-to-devices", async (req: Request, res: Response) => {
  const devices = await loadDevices();
  if (!devices.length) {
    return void res.status(502).json({
      results: [],
      success: false,
      error: "No Hikvision devices configured — add a device in Access Control first",
    });
  }
  const members = await readAllMembers();
  const member = members.find(
    (m) => m.id === req.params.memberId || m.employeeNo === req.params.memberId,
  ) as Record<string, string> | undefined;
  if (!member) {
    return void res.status(404).json({ error: "Member not found" });
  }

  const { photoBase64: bodyPhoto, cardType } = req.body as {
    photoBase64?: string;
    cardType?: string;
  };
  // Use card from request body OR from stored member credential
  const cardNo: string | undefined = (req.body as { cardNo?: string }).cardNo ?? (member.cardNo as string | undefined);

  // Use face photo from request body, OR persisted face file on disk,
  // OR the member's Cloudinary photo (captured during onboarding, QR
  // registration, or Face ID enrollment).
  const faceFilePath = path.join(FACES_DIR, `${member.employeeNo}.jpg`);
  let photoBase64 = bodyPhoto;
  if (!photoBase64 && fs.existsSync(faceFilePath)) {
    photoBase64 = fs.readFileSync(faceFilePath).toString("base64");
  }
  if (!photoBase64 && member.photoUrl) {
    photoBase64 = await fetchPhotoAsBase64(member.photoUrl);
  }

  const results: { deviceId: string; deviceName: string; userPush: boolean; cardPush?: boolean; facePush?: boolean; error?: string }[] = [];

  for (const device of devices) {
    const r: (typeof results)[0] = { deviceId: device.id, deviceName: device.name, userPush: false };
    try {
      const client = new HikvisionClient(device);

      // 1. Create user record on device
      const userRes = await client.createUser({
        employeeNo: member.employeeNo,
        name: member.name,
        startDate: member.startDate,
        endDate: member.endDate,
      });
      r.userPush = userRes.status === 200;
      if (!r.userPush) r.error = describeHikError(userRes);

      // 2. Push RFID card if available
      if (cardNo) {
        const cardRes = await client.addCard({
          employeeNo: member.employeeNo,
          cardNo,
          cardType: cardType || "normalCard",
          leaderCard: "0",
          startDate: member.startDate || new Date().toISOString().slice(0, 10),
          endDate: member.endDate || new Date(Date.now() + 31536000000).toISOString().slice(0, 10),
        });
        r.cardPush = cardRes.status === 200;
        if (!r.cardPush) r.error = describeHikError(cardRes);
      }

      // 3. Push face photo if provided (requires the user to already exist
      // on the device — createUser above must have succeeded first).
      // A short settle delay after the user/card writes avoids a real
      // DS-K1T-series quirk where an immediate face upload right after a
      // user/card write can get rejected with an empty 503 response.
      if (photoBase64 && r.userPush) {
        await new Promise((res) => setTimeout(res, 800));
        const faceRes = await client.uploadFaceBase64(member.employeeNo, photoBase64, "1", member.name);
        r.facePush = faceRes.status === 200;
        if (!r.facePush) r.error = describeHikError(faceRes);
      }
    } catch (err) {
      r.error = (err as Error).message;
    }
    results.push(r);
  }

  // Persist credential metadata back to member record and save face file to disk
  const anySynced = results.some((r) => r.userPush);
  if (anySynced) {
    const patch: Record<string, unknown> = { lastSyncedAt: new Date().toISOString() };
    if (cardNo) patch.cardNo = cardNo;
    const anyFaceSynced = results.some((r) => r.facePush);
    if (photoBase64 && anyFaceSynced) {
      // Save face photo to disk for future re-sync without re-upload
      // Strip data URL prefix (data:image/jpeg;base64,...) before writing raw bytes
      try {
        const pureB64 = photoBase64.includes(",") ? photoBase64.split(",")[1] : photoBase64;
        fs.mkdirSync(FACES_DIR, { recursive: true });
        fs.writeFileSync(faceFilePath, Buffer.from(pureB64, "base64"));
      } catch { /* non-fatal */ }
      patch.hasFaceEnrolled = true;

      // Also upload to Cloudinary for permanent cloud storage of face photo,
      // unless we already sourced the photo from the member's existing
      // Cloudinary photoUrl (no need to re-upload the same image).
      if (bodyPhoto && isCloudinaryConfigured()) {
        try {
          const cloudResult = await uploadToCloudinary(
            bodyPhoto,
            `member_${member.employeeNo}`,
            "deffizzy-gym/members"
          );
          if (cloudResult) patch.photoUrl = cloudResult.url;
        } catch { /* non-fatal — disk copy is the fallback */ }
      }
    }
    await patchMember(member.employeeNo, patch);
  }

  // Determine whether the credentials the caller actually asked to sync made
  // it onto at least one device. A device being unreachable/erroring should
  // NEVER be reported to the client as a success — that silently hides
  // failures (e.g. member "enrolled" in the UI but nothing on the physical
  // device, and hasFaceEnrolled never actually gets set).
  const anyUserSynced = results.some((r) => r.userPush);
  const faceRequested = !!photoBase64;
  const cardRequested = !!cardNo;
  const faceOk = !faceRequested || results.some((r) => r.facePush);
  const cardOk = !cardRequested || results.some((r) => r.cardPush);
  const success = anyUserSynced && faceOk && cardOk;

  let error: string | undefined;
  if (!success) {
    const deviceErrors = results
      .filter((r) => r.error)
      .map((r) => `${r.deviceName}: ${r.error}`)
      .join("; ");
    if (!anyUserSynced) {
      error = deviceErrors
        ? `Could not reach any device (${deviceErrors})`
        : "Could not reach any configured device";
    } else if (faceRequested && !faceOk) {
      error = deviceErrors
        ? `Face photo was not accepted by any device (${deviceErrors})`
        : "Face photo was not accepted by any device";
    } else if (cardRequested && !cardOk) {
      error = deviceErrors
        ? `Card was not accepted by any device (${deviceErrors})`
        : "Card was not accepted by any device";
    }
  }

  res.status(success ? 200 : 502).json({
    results,
    synced: results.filter((r) => r.userPush).length,
    total: devices.length,
    success,
    ...(error ? { error } : {}),
  });
});

/* ── Member sync status across all devices ────────────────────────────────── */

router.get("/hik/members/:memberId/sync-status", async (req: Request, res: Response) => {
  if (!requireStaffUser(req, res)) return;
  const devices = await loadDevices();
  const members = await readAllMembers();
  const member = members.find(
    (m) => m.id === req.params.memberId || m.employeeNo === req.params.memberId,
  ) as Record<string, string> | undefined;
  if (!member) return void res.status(404).json({ error: "Member not found" });

  const statuses: { deviceId: string; deviceName: string; online: boolean; hasCard: boolean; hasFace: boolean; hasFingerprint: boolean; error?: string }[] = [];

  for (const device of devices) {
    const s: (typeof statuses)[0] = { deviceId: device.id, deviceName: device.name, online: false, hasCard: false, hasFace: false, hasFingerprint: false };
    try {
      const client = new HikvisionClient(runtimeDevice(device));
      s.online = await client.ping();
      if (s.online) {
        const [cards, faces, fingerprints] = await Promise.allSettled([
          client.searchCards(1, 5, member.employeeNo),
          client.searchFaces(member.employeeNo),
          client.searchFingerprints(member.employeeNo),
        ]);
        if (cards.status === "fulfilled") {
          const cs = cards.value.data?.CardInfoSearch as Record<string, unknown> | undefined;
          s.hasCard = ((cs?.totalMatches as number) || 0) > 0;
        }
        if (faces.status === "fulfilled") {
          const fd = faces.value.data as Record<string, unknown> | undefined;
          // Hikvision face response shapes vary by firmware — check all known paths
          const fr = (fd?.FaceDataRecord ?? fd?.FaceInfo ?? fd?.FaceData) as unknown[] | undefined;
          const totalMatches = (fd?.FaceDataSearch as Record<string, unknown> | undefined)?.totalMatches;
          s.hasFace =
            (Array.isArray(fr) && fr.length > 0) ||
            (typeof totalMatches === "number" && totalMatches > 0);
        }
        if (fingerprints.status === "fulfilled" && fingerprints.value.status === 200) {
          const fp = fingerprints.value.data;
          const records = fp.FingerPrintInfo as unknown[] | undefined;
          const search = fp.FingerPrintSearch as Record<string, unknown> | undefined;
          s.hasFingerprint =
            (Array.isArray(records) && records.length > 0) ||
            (typeof search?.totalMatches === "number" && search.totalMatches > 0);
        }
      }
    } catch (err) {
      s.error = (err as Error).message;
    }
    statuses.push(s);
  }

  res.json({ statuses, employeeNo: member.employeeNo, memberName: member.name });
});

/* ── Bulk sync all active members to a single device ────────────────────────── */

type BulkSyncRow = {
  employeeNo: string;
  name: string;
  pushed: boolean;
  cardPushed?: boolean;
  facePushed?: boolean;
  error?: string;
};

type BulkSyncSummary = {
  deviceId: string;
  deviceName: string;
  results: BulkSyncRow[];
  pushed: number;
  failed: number;
  total: number;
};

function localSyncFailures(results: BulkSyncRow[]): LocalSyncFailure[] {
  return results
    .filter((row) => !row.pushed || row.cardPushed === false || row.facePushed === false)
    .map((row) => ({
      employeeNo: row.employeeNo,
      name: row.name,
      userPushed: row.pushed,
      ...(row.cardPushed !== undefined ? { cardPushed: row.cardPushed } : {}),
      ...(row.facePushed !== undefined ? { facePushed: row.facePushed } : {}),
      error: row.error || (!row.pushed ? "Member push failed" : "One or more member credentials failed"),
    }));
}

async function recordLocalSyncHistory(input: {
  operator: TokenPayload;
  deviceId: string;
  deviceName: string;
  startedAt: Date;
  completedAt: Date;
  result?: BulkSyncSummary;
  error?: string;
}): Promise<void> {
  const results = input.result?.results ?? [];
  const failures = localSyncFailures(results);
  const status = input.error
    ? "failed"
    : failures.length === 0
      ? "success"
      : input.result?.pushed
        ? "partial"
        : "failed";

  await db.insert(localSyncHistoryTable).values({
    id: crypto.randomUUID(),
    operatorUserId: input.operator.userId,
    operatorUsername: input.operator.username,
    operatorName: input.operator.name,
    operatorRole: input.operator.role,
    deviceId: input.deviceId,
    deviceName: input.deviceName,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    status,
    total: input.result?.total ?? 0,
    pushed: input.result?.pushed ?? 0,
    failed: input.result?.failed ?? 0,
    cardsPushed: results.filter((row) => row.cardPushed === true).length,
    facesPushed: results.filter((row) => row.facePushed === true).length,
    failures,
    error: input.error ?? null,
  });
}

async function pushActiveMembersToDevice(deviceId: string): Promise<BulkSyncSummary> {
  return withDeviceLock(deviceId, async () => {
    const { client, device } = await getClient(deviceId);
    const allMembers = await readAllMembers() as Array<Record<string, string>>;
    const now = new Date();
    const activeMembers = allMembers.filter((m) => {
      if (!m.endDate) return true;
      return new Date(m.endDate) >= now;
    });

    const results: BulkSyncRow[] = [];

    for (const member of activeMembers) {
      const r: BulkSyncRow = { employeeNo: member.employeeNo, name: member.name, pushed: false };
      try {
        const userRes = await client.createUser({
          employeeNo: member.employeeNo,
          name: member.name,
          startDate: member.startDate,
          endDate: member.endDate,
        });
        r.pushed = userRes.status === 200;
        if (!r.pushed) r.error = describeHikError(userRes);

        if (member.cardNo) {
          const cardRes = await client.addCard({
            employeeNo: member.employeeNo,
            cardNo: member.cardNo,
            cardType: "normalCard",
            leaderCard: "0",
            startDate: member.startDate || now.toISOString().slice(0, 10),
            endDate: member.endDate || new Date(now.getTime() + 31536000000).toISOString().slice(0, 10),
          });
          r.cardPushed = cardRes.status === 200;
          if (!r.cardPushed) r.error = describeHikError(cardRes);
        }

        const faceFilePath = path.join(FACES_DIR, `${member.employeeNo}.jpg`);
        let photoB64: string | undefined;
        if (fs.existsSync(faceFilePath)) {
          photoB64 = fs.readFileSync(faceFilePath).toString("base64");
        } else if (member.photoUrl) {
          photoB64 = await fetchPhotoAsBase64(member.photoUrl);
        }
        // Face upload requires the user to already exist on the device. A short
        // settle delay avoids the DS-K1T empty-503 race after user/card writes.
        if (photoB64 && r.pushed) {
          await new Promise((resolve) => setTimeout(resolve, 800));
          const faceRes = await client.uploadFaceBase64(member.employeeNo, photoB64, "1", member.name);
          r.facePushed = faceRes.status === 200;
          if (!r.facePushed) r.error = describeHikError(faceRes);
          if (r.facePushed) {
            try {
              const pureB64 = photoB64.includes(",") ? photoB64.split(",")[1] : photoB64;
              fs.mkdirSync(FACES_DIR, { recursive: true });
              fs.writeFileSync(faceFilePath, Buffer.from(pureB64, "base64"));
            } catch { /* non-fatal */ }
            await patchMember(member.employeeNo, { hasFaceEnrolled: true });
          }
        }

        if (r.pushed) {
          await patchMember(member.employeeNo, { lastSyncedAt: new Date().toISOString() });
        }
      } catch (err) {
        r.error = (err as Error).message;
      }
      results.push(r);
    }

    return {
      deviceId: device.id,
      deviceName: device.name,
      results,
      pushed: results.filter((r) => r.pushed).length,
      failed: results.filter((r) => !r.pushed || r.cardPushed === false || r.facePushed === false).length,
      total: results.length,
    };
  });
}

router.post("/hik/devices/:id/bulk-sync", async (req: Request, res: Response) => {
  try {
    res.json(await pushActiveMembersToDevice(paramStr(req.params.id)));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Restricted LAN-only sync for the front-desk workstation ──────────────── */

router.get("/hik/local-sync-history", async (req: Request, res: Response) => {
  if (!requireStaffUser(req, res)) return;

  const requestedLimit = Number(req.query.limit);
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(Math.floor(requestedLimit), 100)
    : 25;
  const from = typeof req.query.from === "string" ? req.query.from : "";
  const to = typeof req.query.to === "string" ? req.query.to : "";
  const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : "";
  const operator = typeof req.query.operator === "string" ? req.query.operator.trim() : "";
  const status = typeof req.query.status === "string" &&
    ["success", "partial", "failed"].includes(req.query.status)
    ? req.query.status
    : "";
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : "";
  const filters = [];

  if (from) {
    const fromDate = new Date(`${from}T00:00:00.000Z`);
    if (!Number.isNaN(fromDate.getTime())) filters.push(sql`${localSyncHistoryTable.startedAt} >= ${fromDate}`);
  }
  if (to) {
    const toDate = new Date(`${to}T00:00:00.000Z`);
    if (!Number.isNaN(toDate.getTime())) {
      toDate.setUTCDate(toDate.getUTCDate() + 1);
      filters.push(sql`${localSyncHistoryTable.startedAt} < ${toDate}`);
    }
  }
  if (deviceId) filters.push(eq(localSyncHistoryTable.deviceId, deviceId));
  if (operator) {
    const pattern = `%${operator.replace(/[%_]/g, "\\$&")}%`;
    filters.push(sql`(
      ${localSyncHistoryTable.operatorName} ILIKE ${pattern} ESCAPE '\\'
      OR ${localSyncHistoryTable.operatorUsername} ILIKE ${pattern} ESCAPE '\\'
    )`);
  }
  if (status) filters.push(eq(localSyncHistoryTable.status, status as "success" | "partial" | "failed"));
  if (cursor) {
    const separator = cursor.lastIndexOf("|");
    const cursorDate = separator === -1 ? cursor : cursor.slice(0, separator);
    const cursorId = separator === -1 ? "" : cursor.slice(separator + 1);
    const parsedCursorDate = new Date(cursorDate);
    if (!Number.isNaN(parsedCursorDate.getTime())) {
      filters.push(cursorId
        ? sql`(
            ${localSyncHistoryTable.startedAt} < ${parsedCursorDate}
            OR (
              ${localSyncHistoryTable.startedAt} = ${parsedCursorDate}
              AND ${localSyncHistoryTable.id} < ${cursorId}
            )
          )`
        : sql`${localSyncHistoryTable.startedAt} < ${parsedCursorDate}`);
    }
  }

  try {
    const rows = await db
      .select()
      .from(localSyncHistoryTable)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(localSyncHistoryTable.startedAt), desc(localSyncHistoryTable.id))
      .limit(limit);

    res.json({
      history: rows.map((row) => ({
        id: row.id,
        operator: {
          userId: row.operatorUserId,
          username: row.operatorUsername,
          name: row.operatorName,
          role: row.operatorRole,
        },
        deviceId: row.deviceId,
        deviceName: row.deviceName,
        startedAt: row.startedAt.toISOString(),
        completedAt: row.completedAt.toISOString(),
        status: row.status,
        total: row.total,
        pushed: row.pushed,
        failed: row.failed,
        cardsPushed: row.cardsPushed,
        facesPushed: row.facesPushed,
        failures: row.failures,
        error: row.error,
      })),
      nextCursor: rows.length === limit
        ? `${rows[rows.length - 1].startedAt.toISOString()}|${rows[rows.length - 1].id}`
        : null,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

router.get("/local-sync/devices", async (req: Request, res: Response) => {
  if (!requireLocalSyncUser(req, res)) return;
  const devices = await loadDevices();
  res.json({
    devices: devices.map((device) => ({
      id: device.id,
      name: "Local terminal",
      ready: Boolean(device.localIp),
    })),
  });
});

router.get("/local-sync/devices/:id/status", async (req: Request, res: Response) => {
  if (!requireLocalSyncUser(req, res)) return;
  const id = paramStr(req.params.id);
  try {
    await withDeviceLock(id, async () => {
      const { client, device } = await getClient(id);
      const info = await client.getDeviceInfo();
      const di = info.data?.DeviceInfo as Record<string, unknown> | undefined;
      res.json({
        online: info.status === 200,
        deviceName: (di?.deviceName as string) || device.name,
        model: (di?.model as string) || "Unknown",
        error: info.status === 200 ? undefined : describeHikError(info),
      });
    });
  } catch (err) {
    res.json({ online: false, error: (err as Error).message });
  }
});

router.post("/local-sync/devices/:id/push-members", async (req: Request, res: Response) => {
  const operator = requireLocalSyncUser(req, res);
  if (!operator) return;
  const startedAt = new Date();
  const deviceId = paramStr(req.params.id);
  let result: BulkSyncSummary;
  try {
    result = await pushActiveMembersToDevice(deviceId);
  } catch (err) {
    const message = (err as Error).message;
    await recordLocalSyncHistory({
      operator,
      deviceId,
      deviceName: "Unknown terminal",
      startedAt,
      completedAt: new Date(),
      error: message,
    }).catch((historyErr) => {
      console.error("[hikvision] Could not record failed local sync", historyErr);
    });
    res.status(500).json({ error: message });
    return;
  }

  try {
    await recordLocalSyncHistory({
      operator,
      deviceId: result.deviceId,
      deviceName: result.deviceName,
      startedAt,
      completedAt: new Date(),
      result,
    });
  } catch (historyErr) {
    console.error("[hikvision] Could not record local sync", historyErr);
    res.status(500).json({
      error: "Sync completed, but its audit record could not be saved",
      result,
    });
    return;
  }

  res.status(result.failed ? 502 : 200).json(result);
});

/* ── Push fingerprint template to all devices ────────────────────────────────── */

router.post("/hik/members/:memberId/fingerprint-to-devices", async (req: Request, res: Response) => {
  if (!requireStaffUser(req, res)) return;
  const devices = await loadDevices();
  if (!devices.length) {
    return void res.json({ results: [], message: "No devices configured" });
  }
  const members = await readAllMembers();
  const member = members.find(
    (m) => m.id === req.params.memberId || m.employeeNo === req.params.memberId,
  ) as Record<string, string> | undefined;
  if (!member) return void res.status(404).json({ error: "Member not found" });

  const { templateBase64, fingerNo, fingerType } = req.body as {
    templateBase64: string;
    fingerNo?: number;
    fingerType?: string;
  };
  const template = validateFingerprintTemplate(templateBase64);
  if (!template.valid) return void res.status(400).json({ error: template.error });
  if (fingerNo !== undefined && (!Number.isInteger(fingerNo) || fingerNo < 1 || fingerNo > 10)) {
    return void res.status(400).json({ error: "fingerNo must be an integer from 1 to 10" });
  }
  if (fingerType !== undefined && fingerType !== "normalFP") {
    return void res.status(400).json({ error: "Unsupported fingerprint type" });
  }

  const results: { deviceId: string; deviceName: string; pushed: boolean; error?: string }[] = [];
  for (const device of devices) {
    const r: (typeof results)[0] = { deviceId: device.id, deviceName: device.name, pushed: false };
    try {
      const client = new HikvisionClient(runtimeDevice(device));
      const fpRes = await client.addFingerprint({
        employeeNo: member.employeeNo,
        fingerData: template.value,
        fingerType: fingerType || "normalFP",
        fingerID: fingerNo ?? 1,
      });
      r.pushed = fpRes.status === 200;
      if (!r.pushed) r.error = describeHikError(fpRes);
    } catch (err) {
      r.error = (err as Error).message;
    }
    results.push(r);
  }

  if (results.some((r) => r.pushed)) {
    await patchMember(member.employeeNo, { lastSyncedAt: new Date().toISOString() });
  }

  const pushed = results.filter((r) => r.pushed).length;
  res.status(pushed === devices.length ? 200 : 502).json({ results, pushed, total: devices.length });
});

/* ── Trigger fingerprint capture on device ──────────────────────────────────── */

router.post("/hik/devices/:id/fingerprints/capture", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const { employeeNo, fingerNo } = req.body as { employeeNo: string; fingerNo?: number };
    if (!employeeNo) {
      return void res.status(400).json({ error: "employeeNo is required" });
    }
    // Hikvision ISAPI: trigger device to enter fingerprint capture mode for this user
    const result = await client._request(
      "PUT",
      "/ISAPI/AccessControl/CaptureFingerPrint?format=json",
      { CaptureFingerPrint: { employeeNo, fingerNo: fingerNo ?? 0 } },
    );
    res.json({
      triggered: result.status === 200,
      message: result.status === 200
        ? "Device is now in fingerprint capture mode. Ask member to place finger on the terminal sensor."
        : "Device did not acknowledge — check that member is provisioned on this device first.",
      result: result.data,
      raw: result.raw,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── GET /hikvision/sync-data — members with Cloudinary photos pending Hikvision sync ── */
router.get("/hikvision/sync-data", async (_req: Request, res: Response) => {
  const rows = await db.select({
    employeeNo: membersTable.employeeNo,
    name: membersTable.name,
    startDate: membersTable.startDate,
    endDate: membersTable.endDate,
    photoUrl: membersTable.photoUrl,
    hasFaceEnrolled: membersTable.hasFaceEnrolled,
  }).from(membersTable);

  const pending = rows
    .filter((m) => m.photoUrl && !m.hasFaceEnrolled)
    .map((m) => ({
      employeeNo: m.employeeNo,
      name: m.name,
      startDate: m.startDate,
      endDate: m.endDate,
      photoUrl: m.photoUrl as string,
    }));

  res.json({ members: pending, total: pending.length });
});

/* ── POST /hikvision/mark-synced — called by hikvision_sync.py after successful device push ── */
router.post("/hikvision/mark-synced", async (req: Request, res: Response) => {
  const { employeeNo } = req.body as { employeeNo?: string };
  if (!employeeNo) return void res.status(400).json({ error: "employeeNo is required" });

  const rows = await db.select({ id: membersTable.id }).from(membersTable)
    .where(eq(membersTable.employeeNo, employeeNo)).limit(1);
  if (!rows.length) return void res.status(404).json({ error: "Member not found" });

  await db.update(membersTable).set({
    hasFaceEnrolled: true,
    lastSyncedAt: new Date().toISOString(),
    updatedAt: new Date(),
  }).where(eq(membersTable.employeeNo, employeeNo));

  res.json({ success: true, employeeNo, hasFaceEnrolled: true });
});

/* ── Reset all device members to Long-Term (no fake expiry dates) ────────── */
router.post("/hik/devices/:id/reset-validity", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const users = await client.getAllUsers() as Record<string, unknown>[];
    let fixed = 0, failed = 0;
    for (const u of users) {
      const empNo = String(u.employeeNo ?? "");
      if (!empNo) continue;
      // Look up matching app member for real dates
      const [appMember] = await db
        .select({ startDate: membersTable.startDate, endDate: membersTable.endDate })
        .from(membersTable)
        .where(eq(membersTable.employeeNo, empNo))
        .limit(1);
      const startDate = appMember?.startDate || undefined;
      const endDate   = appMember?.endDate   || undefined;
      try {
        await client.assignDoorPermission(empNo, { startDate, endDate });
        fixed++;
      } catch { failed++; }
    }
    res.json({ fixed, failed, total: users.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Sync face photos from device → Cloudinary ───────────────────────────── */
router.post("/hik/devices/:id/sync-faces", async (req: Request, res: Response) => {
  try {
    const { client } = await getClient(paramStr(req.params.id));
    const allMembers = await readAllMembers() as Array<Record<string, string>>;
    // Only process members that don't already have a Cloudinary photo URL
    const needsFace = allMembers.filter((m) => !m.photoUrl);

    let synced = 0, failed = 0, skipped = 0;
    for (const member of needsFace) {
      const buf = await client.downloadFacePicture(member.employeeNo);
      if (!buf) { skipped++; continue; }
      try {
        if (isCloudinaryConfigured()) {
          const b64 = buf.toString("base64");
          const result = await uploadToCloudinary(b64, `face_${member.employeeNo}`, "deffizzy-gym/faces");
          if (result) {
            await patchMember(member.employeeNo, { photoUrl: result.url, hasFaceEnrolled: true });
            synced++;
          } else { failed++; }
        } else {
          // No Cloudinary — cache to disk so future syncs can push it back
          fs.mkdirSync(FACES_DIR, { recursive: true });
          fs.writeFileSync(path.join(FACES_DIR, `${member.employeeNo}.jpg`), buf);
          await patchMember(member.employeeNo, { hasFaceEnrolled: true });
          synced++;
        }
      } catch { failed++; }
    }
    res.json({ synced, failed, skipped, total: needsFace.length });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

/* ── Pull historical access events from device → attendance DB ───────────── */
router.post("/hik/devices/:id/pull-history", async (req: Request, res: Response) => {
  try {
    const { client, device } = await getClient(paramStr(req.params.id));
    const now = new Date();
    const yearsBack = Number((req.body as Record<string, unknown>)?.years ?? 1);
    const oneYearAgo = new Date(now.getTime() - yearsBack * 365 * 24 * 60 * 60 * 1000);
    const startTime = oneYearAgo.toISOString().replace("Z", "+00:00");
    const endTime   = now.toISOString().replace("Z", "+00:00");

    let inserted = 0, skipped = 0, page = 1;
    const MAX_PAGES = 200; // cap at 20,000 events

    while (page <= MAX_PAGES) {
      const hikRes = await client.searchEvents({ startTime, endTime, page, pageSize: 100 });
      const acsEvent = hikRes.data?.AcsEvent as Record<string, unknown> | undefined;
      // DS-K1T returns InfoList; some firmware uses AcsEventInfo
      const infoList = (acsEvent?.InfoList ?? acsEvent?.AcsEventInfo ?? []) as Record<string, unknown>[];
      if (!infoList.length) break;

      for (const ev of infoList) {
        const acs = ((ev.AccessControllerEvent ?? ev.CardHolderTrafficEvent ?? {}) as Record<string, unknown>);
        const empNo = String(acs.employeeNoString ?? acs.employeeNo ?? ev.employeeNoString ?? ev.employeeNo ?? "");
        if (!empNo) { skipped++; continue; }

        const ts = String(ev.dateTime ?? acs.time ?? ev.time ?? "");
        const timestamp = ts ? new Date(ts) : null;
        if (!timestamp || isNaN(timestamp.getTime())) { skipped++; continue; }

        const rawDir = String(acs.flapsDirection ?? acs.type ?? "").toLowerCase();
        const direction =
          rawDir === "forward" || rawDir === "entry" || rawDir === "in" ? "entry" :
          rawDir === "backward" || rawDir === "exit" || rawDir === "out" ? "exit" : "unknown";

        try {
          await db.insert(attendanceTable).values({
            id: crypto.randomUUID(),
            timestamp,
            employeeNo: empNo,
            name: String(acs.name ?? ev.name ?? ""),
            cardNo: String(acs.cardNo ?? ev.cardNo ?? ""),
            credentialType: String(acs.currentVerifyMode ?? acs.cardType ?? ""),
            doorNo: Number(acs.doorNo ?? ev.doorNo ?? 0),
            deviceId: device.id,
            deviceName: device.name,
            direction,
            eventType: String(ev.eventType ?? ev.major ?? ""),
            membershipStatus: "synced",
            raw: ev as Record<string, unknown>,
          });
          inserted++;
        } catch { skipped++; }
      }

      const totalMatches = Number(acsEvent?.totalMatches ?? 0);
      if (infoList.length < 100 || (totalMatches > 0 && inserted + skipped >= totalMatches)) break;
      page++;
    }

    res.json({ inserted, skipped, pages: page });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
