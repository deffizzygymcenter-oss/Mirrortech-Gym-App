import http from "http";
import https from "https";
import crypto from "crypto";

export interface HikvisionConfig {
  host: string;
  port?: number;
  username: string;
  password: string;
  protocol?: "http" | "https";
  timeout?: number;
}

export interface HikvisionResponse {
  status: number;
  data: Record<string, unknown>;
  raw: string;
}

export function isHikvisionResponseSuccessful(response: HikvisionResponse): boolean {
  if (response.status < 200 || response.status >= 300) return false;

  const body = response.data ?? {};
  const nested = body.ResponseStatus;
  const status = nested && typeof nested === "object"
    ? nested as Record<string, unknown>
    : body;
  const statusCode = status.statusCode;

  if (statusCode !== undefined && statusCode !== null && statusCode !== "") {
    return Number(statusCode) === 1;
  }

  const subStatusCode = String(status.subStatusCode ?? "").trim().toLowerCase();
  const statusString = String(status.statusString ?? "").trim().toLowerCase();
  return !status.errorMsg
    && (!subStatusCode || subStatusCode === "ok")
    && (!statusString || statusString === "ok");
}

export interface FacePictureReadback {
  status?: number;
  contentType?: string;
  byteLength?: number;
  reason: string;
  photo?: Buffer;
}

function describePayloadShape(value: unknown): unknown {
  if (Array.isArray(value)) {
    return {
      type: "array",
      length: value.length,
      itemShape: value.length > 0 ? describePayloadShape(value[0]) : "empty",
    };
  }
  if (value === null) return "null";
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        describePayloadShape(item),
      ]),
    );
  }
  return typeof value;
}

const SENSITIVE_LOG_FIELD = /finger.*data|template.?base64|password|token|authorization|employee.?no/i;

function redactSensitiveLogValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSensitiveLogValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        SENSITIVE_LOG_FIELD.test(key) ? "[REDACTED]" : redactSensitiveLogValue(item),
      ]),
    );
  }
  return value;
}

function redactRawResponseBody(raw: string): string {
  try {
    return JSON.stringify(redactSensitiveLogValue(JSON.parse(raw)));
  } catch {
    return raw
      .replace(
        /<((?:[\w.-]+:)?(?:finger\w*data|templatebase64|password|token|authorization|employeeno))(\s[^>]*)?>([\s\S]*?)<\/\1>/gi,
        "<$1$2>[REDACTED]</$1>",
      )
      .replace(
        /((?:finger\w*data|template.?base64|password|token|authorization|employee.?no)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
        "$1[REDACTED]",
      );
  }
}

export class HikvisionClient {
  private host: string;
  private port: number;
  private username: string;
  private password: string;
  private protocol: "http" | "https";
  private timeout: number;

  constructor(config: HikvisionConfig) {
    this.host = config.host;
    this.port = config.port || 80;
    this.username = config.username;
    this.password = config.password;
    this.protocol = config.protocol || "http";
    this.timeout = config.timeout || 10000;
  }

  private _md5(str: string): string {
    return crypto.createHash("md5").update(str).digest("hex");
  }

  private _parseWWWAuth(header: string): Record<string, string> {
    const result: Record<string, string> = {};
    const parts = header.replace("Digest ", "").split(",");
    for (const part of parts) {
      const m = part.trim().match(/(\w+)="?([^"]*)"?/);
      if (m) result[m[1]] = m[2];
    }
    return result;
  }

  private _buildDigestAuth(
    method: string,
    uri: string,
    authParams: Record<string, string>,
  ): string {
    const { realm, nonce, qop } = authParams;
    const nc = "00000001";
    const cnonce = crypto.randomBytes(8).toString("hex");
    const ha1 = this._md5(`${this.username}:${realm}:${this.password}`);
    const ha2 = this._md5(`${method}:${uri}`);
    let response: string;
    if (qop === "auth" || qop === "auth-int") {
      response = this._md5(`${ha1}:${nonce}:${nc}:${cnonce}:auth:${ha2}`);
    } else {
      response = this._md5(`${ha1}:${nonce}:${ha2}`);
    }
    return `Digest username="${this.username}", realm="${realm}", nonce="${nonce}", uri="${uri}", qop=auth, nc=${nc}, cnonce="${cnonce}", response="${response}", algorithm="MD5"`;
  }

  private _xmlToStatus(raw: string): Record<string, unknown> {
    const get = (tag: string) => {
      const m = raw.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
      return m ? m[1] : undefined;
    };
    const statusCode = get("statusCode");
    if (statusCode === undefined) return {};
    return {
      statusCode: Number(statusCode),
      statusString: get("statusString"),
      subStatusCode: get("subStatusCode"),
      errorCode: get("errorCode") ? Number(get("errorCode")) : undefined,
      errorMsg: get("errorMsg"),
    };
  }

  private _parseXmlItems(raw: string, itemTag: string): Record<string, unknown>[] {
    const items: Record<string, unknown>[] = [];
    const itemRegex = new RegExp(`<${itemTag}[^>]*>([\\s\\S]*?)<\\/${itemTag}>`, "g");
    let match;
    while ((match = itemRegex.exec(raw)) !== null) {
      const block = match[1];
      const item: Record<string, unknown> = {};
      const fieldRegex = /<(\w+)>([^<]*)<\/\1>/g;
      let fieldMatch;
      while ((fieldMatch = fieldRegex.exec(block)) !== null) {
        item[fieldMatch[1]] = fieldMatch[2];
      }
      if (Object.keys(item).length > 0) items.push(item);
    }
    return items;
  }

  private _parseXmlInt(raw: string, tag: string): number {
    const m = raw.match(new RegExp(`<${tag}>(\\d+)<\\/${tag}>`));
    return m ? parseInt(m[1], 10) : 0;
  }

  private _parseResponseBody(data: string): Record<string, unknown> {
    if (!data) return {};
    const trimmed = data.trim();
    if (trimmed.startsWith("<")) return this._xmlToStatus(trimmed);
    try {
      return JSON.parse(trimmed);
    } catch {
      return {};
    }
  }

  private _logNon200(
    method: string,
    path: string,
    body: unknown,
    status: number,
    rawResponse: string,
  ): void {
    // Log request structure and the device response, but never biometric data,
    // credentials, or member identifiers.
    console.error(
      "[hikvision] ISAPI non-200 response",
      JSON.stringify({
        method,
        path,
        status,
        payloadShape: describePayloadShape(body),
        rawResponseBody: redactRawResponseBody(rawResponse),
      }),
    );
  }

  _request(
    method: string,
    path: string,
    body: unknown,
    contentType: "json" | "xml" = "json",
  ): Promise<HikvisionResponse> {
    return new Promise((resolve, reject) => {
      const transport = this.protocol === "https" ? https : http;
      const bodyStr =
        contentType === "xml" ? (body as string) || "" : body ? JSON.stringify(body) : "";
      const baseHeaders: Record<string, string | number> = {
        "Content-Type": contentType === "xml" ? "application/xml" : "application/json",
        Accept: contentType === "xml" ? "application/xml" : "application/json",
      };
      if (bodyStr)
        baseHeaders["Content-Length"] = Buffer.byteLength(bodyStr);

      const options = {
        hostname: this.host,
        port: this.port,
        path,
        method,
        timeout: this.timeout,
        // Never silently disable certificate verification. Legacy devices with
        // self-signed certificates may opt in explicitly at deployment time.
        rejectUnauthorized: process.env.HIKVISION_ALLOW_INSECURE_TLS !== "true",
        headers: { ...baseHeaders },
      };

      const req1 = transport.request(options, (res1) => {
        if (res1.statusCode === 401) {
          const wwwAuth = res1.headers["www-authenticate"];
          if (!wwwAuth) {
            let challengeBody = "";
            res1.on("data", (chunk) => (challengeBody += chunk));
            res1.on("end", () => {
              this._logNon200(
                method,
                path,
                body,
                res1.statusCode ?? 401,
                challengeBody,
              );
              reject(new Error("No WWW-Authenticate header"));
            });
            return;
          }
          res1.resume();
          const authParams = this._parseWWWAuth(
            Array.isArray(wwwAuth) ? wwwAuth[0] : wwwAuth,
          );
          const authHeader = this._buildDigestAuth(method, path, authParams);

          const req2 = transport.request(
            { ...options, headers: { ...baseHeaders, Authorization: authHeader } },
            (res2) => {
              let data = "";
              res2.on("data", (chunk) => (data += chunk));
              res2.on("end", () => {
                const response = {
                  status: res2.statusCode ?? 0,
                  data: this._parseResponseBody(data),
                  raw: data,
                };
                if (response.status !== 200) {
                  this._logNon200(method, path, body, response.status, data);
                }
                resolve(response);
              });
            },
          );
          req2.on("error", reject);
          req2.on("timeout", () => {
            req2.destroy();
            reject(new Error("Request timed out"));
          });
          if (bodyStr) req2.write(bodyStr);
          req2.end();
        } else {
          let data = "";
          res1.on("data", (chunk) => (data += chunk));
          res1.on("end", () => {
            const response = {
              status: res1.statusCode ?? 0,
              data: this._parseResponseBody(data),
              raw: data,
            };
            if (response.status !== 200) {
              this._logNon200(method, path, body, response.status, data);
            }
            resolve(response);
          });
        }
      });
      req1.on("error", reject);
      req1.on("timeout", () => {
        req1.destroy();
        reject(new Error("Request timed out"));
      });
      if (bodyStr) req1.write(bodyStr);
      req1.end();
    });
  }

  async getDeviceInfo(): Promise<HikvisionResponse> {
    return this._request("GET", "/ISAPI/System/deviceInfo", null);
  }

  async searchCards(
    page = 1,
    pageSize = 20,
    employeeNo = "",
  ): Promise<HikvisionResponse> {
    const searchResultPosition = (page - 1) * pageSize;
    const cond: Record<string, unknown> = {
      searchID: Date.now().toString(),
      searchResultPosition,
      maxResults: pageSize,
    };
    if (employeeNo) cond.EmployeeNoList = [{ employeeNo }];
    return this._request(
      "POST",
      "/ISAPI/AccessControl/CardInfo/Search?format=json",
      { CardInfoSearchCond: cond },
    );
  }

  async getAllCards(): Promise<unknown[]> {
    const cards: unknown[] = [];
    let page = 1;
    while (true) {
      const res = await this.searchCards(page, 50);
      const search = res.data?.CardInfoSearch as Record<string, unknown> | undefined;
      const list = search?.CardInfo as unknown[] | undefined;
      if (!list?.length) break;
      cards.push(...list);
      const total = (search?.totalMatches as number) || 0;
      if (cards.length >= total || total === 0) break;
      page++;
    }
    return cards;
  }

  async searchUsers(
    page = 1,
    pageSize = 30,
    employeeNo = "",
  ): Promise<HikvisionResponse> {
    const searchResultPosition = (page - 1) * pageSize;
    const cond: Record<string, unknown> = {
      searchID: Date.now().toString(),
      searchResultPosition,
      maxResults: pageSize,
    };
    if (employeeNo) cond.EmployeeNoList = [{ employeeNo }];
    return this._request(
      "POST",
      "/ISAPI/AccessControl/UserInfo/Search?format=json",
      { UserInfoSearchCond: cond },
    );
  }

  async getAllUsers(): Promise<unknown[]> {
    const users: unknown[] = [];
    let page = 1;
    while (true) {
      const res = await this.searchUsers(page, 30);
      const search = res.data?.UserInfoSearch as Record<string, unknown> | undefined;
      const list = search?.UserInfo as unknown[] | undefined;
      if (!list?.length) break;
      users.push(...list);
      const total = (search?.totalMatches as number) || 0;
      if (users.length >= total || total === 0) break;
      page++;
    }
    return users;
  }

  async addCard(cardData: Record<string, unknown>): Promise<HikvisionResponse> {
    return this._request(
      "PUT",
      "/ISAPI/AccessControl/CardInfo/Record?format=json",
      { CardInfo: cardData },
    );
  }

  async deleteCard(cardNo: string): Promise<HikvisionResponse> {
    return this._request(
      "PUT",
      "/ISAPI/AccessControl/CardInfo/Delete?format=json",
      { CardInfoDelCond: { CardNoList: [{ cardNo }] } },
    );
  }

  async remoteControlDoor(
    doorNo: number,
    cmd: string,
  ): Promise<HikvisionResponse> {
    return this._request(
      "PUT",
      `/ISAPI/AccessControl/RemoteControl/door/${doorNo}`,
      `<RemoteControlDoor><cmd>${cmd}</cmd></RemoteControlDoor>`,
      "xml",
    );
  }

  async unlockDoor(doorNo = 1): Promise<HikvisionResponse> {
    return this.remoteControlDoor(doorNo, "open");
  }

  async lockDoor(doorNo = 1): Promise<HikvisionResponse> {
    return this.remoteControlDoor(doorNo, "close");
  }

  async lockdownAll(): Promise<HikvisionResponse> {
    return this.remoteControlDoor(1, "alwaysClose");
  }

  async normalMode(doorNo = 1): Promise<HikvisionResponse> {
    return this.remoteControlDoor(doorNo, "close");
  }

  async searchEvents({
    startTime,
    endTime,
    page = 1,
    pageSize = 50,
    major = 5,
    minor = 0,
  }: {
    startTime?: string;
    endTime?: string;
    page?: number;
    pageSize?: number;
    major?: number;
    minor?: number;
  } = {}): Promise<HikvisionResponse> {
    // DS-K1T firmware rejects timestamps that include milliseconds.
    // Strip them: "2026-07-17T13:23:20.123+00:00" → "2026-07-17T13:23:20+00:00"
    const toHikTs = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "+00:00");
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 86400000);
    const start = startTime ? startTime.replace(/\.\d{3}/, "") : toHikTs(dayAgo);
    const end   = endTime   ? endTime.replace(/\.\d{3}/, "")   : toHikTs(now);
    // major is REQUIRED by DS-K1T firmware (omitting it returns HTTP 400).
    // major=5 = Access Control events (card swipe, face, fingerprint, PIN).
    // major=0 returns 0 results on this firmware (no such event category).
    const body = {
      AcsEventCond: {
        searchID: Date.now().toString(),
        searchResultPosition: (page - 1) * pageSize,
        maxResults: pageSize,
        major,
        minor,
        startTime: start,
        endTime: end,
      },
    };
    return this._request(
      "POST",
      "/ISAPI/AccessControl/AcsEvent?format=json",
      body,
    );
  }

  async searchFingerprints(employeeNo = ""): Promise<HikvisionResponse> {
    const body = {
      FingerPrintCond: {
        searchID: Date.now().toString(),
        searchResultPosition: 0,
        maxResults: 50,
        EmployeeNoList: [{ employeeNo: employeeNo || "" }],
      },
    };
    return this._request(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/Search?format=json",
      body,
    );
  }

  async addFingerprint({
    employeeNo,
    fingerData,
    fingerType = "normalFP",
    fingerID = 1,
  }: {
    employeeNo: string;
    fingerData: string;
    fingerType?: string;
    fingerID?: number;
  }): Promise<HikvisionResponse> {
    const isMethodOrCapabilityError = (response: HikvisionResponse): boolean => {
      const error = [
        response.data.errorMsg,
        response.data.subStatusCode,
        response.data.statusString,
      ]
        .map((value) => String(value ?? "").toLowerCase())
        .join(" ")
        .replace(/[\s_-]/g, "");
      return response.status === 404
        || response.status === 405
        || response.status === 501
        || error.includes("methodnotallowed")
        || error.includes("methodnotsupported")
        || error.includes("notsupport")
        || error.includes("unsupported")
        || error.includes("capability");
    };

    const isMethodOrCapabilityException = (error: unknown): boolean => {
      const message = error instanceof Error ? error.message : String(error);
      const normalized = message.toLowerCase().replace(/[\s_-]/g, "");
      return normalized.includes("methodnotallowed")
        || normalized.includes("methodnotsupported")
        || normalized.includes("notsupport")
        || normalized.includes("unsupported")
        || normalized.includes("capability");
    };

    const downloadPath = "/ISAPI/AccessControl/FingerPrintDownload?format=json";
    let downloadResult: HikvisionResponse | undefined;
    try {
      downloadResult = await this._request(
        "POST",
        downloadPath,
        {
          FingerPrintCfg: {
            employeeNo,
            enableCardReader: [1],
            fingerPrintID: fingerID,
            fingerType,
            fingerData,
          },
        },
      );
    } catch (error) {
      if (!isMethodOrCapabilityException(error)) throw error;
    }
    if (downloadResult && !isMethodOrCapabilityError(downloadResult)) {
      return downloadResult;
    }

    const setupPath = "/ISAPI/AccessControl/FingerPrint/SetUp?format=json";
    const setupResult = await this._request(
      "POST",
      setupPath,
      {
        FingerPrintCfg: {
          employeeNo,
          enableCardReader: [1],
          fingerPrintID: fingerID,
          fingerType,
          fingerData,
        },
      },
    );
    if (setupResult.status === 200) return setupResult;

    const setupError = [
      setupResult.data.errorMsg,
      setupResult.data.subStatusCode,
      setupResult.data.statusString,
    ]
      .map((value) => String(value ?? "").toLowerCase())
      .join(" ");
    const shouldTryRecord =
      setupResult.status === 400
      || setupResult.status === 404
      || setupResult.status === 405
      || setupError.includes("methodnotallowed")
      || setupError.includes("method not allowed")
      || setupError.includes("notsupport")
      || setupError.includes("not support");
    if (!shouldTryRecord) return setupResult;

    return this._request(
      "POST",
      "/ISAPI/AccessControl/FingerPrint/Record?format=json",
      { FingerPrintInfo: { employeeNo, fingerType, fingerData, fingerID } },
    );
  }

  async deleteFingerprint(
    employeeNo: string,
    fingerIDs: number[],
  ): Promise<HikvisionResponse> {
    const ids = Array.isArray(fingerIDs) ? fingerIDs : [fingerIDs];
    return this._request(
      "PUT",
      "/ISAPI/AccessControl/FingerPrint/Delete?format=json",
      {
        FingerPrintDelCond: {
          EmployeeNoList: [{ employeeNo }],
          FingerPrintIDList: ids.map((id) => ({ fingerPrintID: id })),
        },
      },
    );
  }

  async deleteAllFingerprints(employeeNo: string): Promise<HikvisionResponse> {
    return this._request(
      "PUT",
      "/ISAPI/AccessControl/FingerPrint/Delete?format=json",
      { FingerPrintDelCond: { EmployeeNoList: [{ employeeNo }] } },
    );
  }

  async searchFaces(
    employeeNo = "",
    FDID = "1",
  ): Promise<HikvisionResponse> {
    const body = {
      FaceDataSearchCond: {
        searchID: Date.now().toString(),
        searchResultPosition: 0,
        maxResults: 50,
        FDID,
        ...(employeeNo ? { FPIDList: [{ FPID: employeeNo }] } : {}),
      },
    };
    return this._request(
      "POST",
      `/ISAPI/Intelligent/FDLib/${FDID}/face/search?format=json`,
      body,
    );
  }

  async deleteFace(employeeNo: string, FDID = "1"): Promise<HikvisionResponse> {
    return this._request(
      "PUT",
      `/ISAPI/Intelligent/FDLib/${FDID}/picture/delete?format=json`,
      { FaceDataDelCond: { FDID, FPIDList: [{ FPID: employeeNo }] } },
    );
  }

  async getFaceLibraries(): Promise<HikvisionResponse> {
    return this._request(
      "GET",
      "/ISAPI/Intelligent/FDLib?format=json",
      null,
    );
  }

  async getBiometricCapabilities(): Promise<HikvisionResponse> {
    return this._request(
      "GET",
      "/ISAPI/AccessControl/FingerPrint/capabilities",
      null,
    );
  }

  _requestMultipart(
    method: string,
    path: string,
    contentType: string,
    bodyBuffer: Buffer,
  ): Promise<HikvisionResponse> {
    return new Promise((resolve, reject) => {
      const transport = this.protocol === "https" ? https : http;
      const baseHeaders: Record<string, string | number> = {
        "Content-Type": contentType,
        Accept: "application/json",
        "Content-Length": bodyBuffer.length,
      };
      const options = {
        hostname: this.host,
        port: this.port,
        path,
        method,
        timeout: this.timeout,
        rejectUnauthorized: false,
        headers: { ...baseHeaders },
      };

      const req1 = transport.request(options, (res1) => {
        if (res1.statusCode === 401) {
          const wwwAuth = res1.headers["www-authenticate"];
          if (!wwwAuth) return reject(new Error("No WWW-Authenticate header"));
          res1.resume();
          const authParams = this._parseWWWAuth(
            Array.isArray(wwwAuth) ? wwwAuth[0] : wwwAuth,
          );
          const authHeader = this._buildDigestAuth(method, path, authParams);
          const req2 = transport.request(
            { ...options, headers: { ...baseHeaders, Authorization: authHeader } },
            (res2) => {
              let data = "";
              res2.on("data", (chunk) => (data += chunk));
              res2.on("end", () => {
                try {
                  resolve({ status: res2.statusCode ?? 0, data: data ? JSON.parse(data) : {}, raw: data });
                } catch {
                  resolve({ status: res2.statusCode ?? 0, data: {}, raw: data });
                }
              });
            },
          );
          req2.on("error", reject);
          req2.on("timeout", () => { req2.destroy(); reject(new Error("Request timed out")); });
          req2.write(bodyBuffer);
          req2.end();
        } else {
          let data = "";
          res1.on("data", (chunk) => (data += chunk));
          res1.on("end", () => {
            try {
              resolve({ status: res1.statusCode ?? 0, data: data ? JSON.parse(data) : {}, raw: data });
            } catch {
              resolve({ status: res1.statusCode ?? 0, data: {}, raw: data });
            }
          });
        }
      });
      req1.on("error", reject);
      req1.on("timeout", () => { req1.destroy(); reject(new Error("Request timed out")); });
      req1.write(bodyBuffer);
      req1.end();
    });
  }

  async createUser(user: {
    employeeNo: string;
    name: string;
    startDate?: string;
    endDate?: string;
  }): Promise<HikvisionResponse> {
    const today = new Date().toISOString().slice(0, 10);
    // DS-K1T firmware requires the full Valid object even when enable=false.
    // enable:false = "Long-Term Effective User" toggle ON (no real expiry).
    // We still supply begin/endTime because some firmware rejects the payload
    // without them even when enable is false.
    const hasRealDates = !!(user.startDate && user.endDate);
    const valid = hasRealDates
      ? { enable: true,  beginTime: `${user.startDate || today}T00:00:00`, endTime: `${user.endDate}T23:59:59` }
      : { enable: false, beginTime: "2000-01-01T00:00:00", endTime: "2037-12-31T23:59:59" };
    return this._request("PUT", "/ISAPI/AccessControl/UserInfo/SetUp?format=json", {
      UserInfo: {
        employeeNo: user.employeeNo,
        name: user.name,
        userType: "normal",
        Valid: valid,
        // doorRight + RightPlan are required on DS-K1T-series terminals to
        // grant actual door-opening permission. Without these the device
        // recognises the face/card but shows "No Permission" at the door.
        // planTemplateNo "1" is the factory-default "All Day" time template
        // present on every Hikvision terminal out of the box — the same plan
        // that the device's local-UI enrollment auto-assigns.
        doorRight: "1",
        RightPlan: [{ doorNo: 1, planTemplateNo: "1" }],
      },
    });
  }

  // Assign door-opening permission to a user that already exists on the device
  // (e.g. enrolled before this fix was in place). Safe to call on users that
  // already have the right plan — the device simply overwrites with the same value.
  async assignDoorPermission(
    employeeNo: string,
    opts?: { startDate?: string; endDate?: string },
  ): Promise<HikvisionResponse> {
    // The device requires userType AND Valid even on patch-only calls.
    const today = new Date().toISOString().slice(0, 10);
    const hasRealDates = !!(opts?.startDate || opts?.endDate);
    const valid = hasRealDates
      ? { enable: true,  beginTime: `${opts?.startDate || today}T00:00:00`, endTime: `${opts?.endDate}T23:59:59` }
      : { enable: false, beginTime: "2000-01-01T00:00:00", endTime: "2037-12-31T23:59:59" };
    return this._request("PUT", "/ISAPI/AccessControl/UserInfo/SetUp?format=json", {
      UserInfo: {
        employeeNo,
        userType: "normal",
        Valid: valid,
        doorRight: "1",
        RightPlan: [{ doorNo: 1, planTemplateNo: "1" }],
      },
    });
  }

  async uploadFaceBase64(
    employeeNo: string,
    base64Jpeg: string,
    FDID = "1",
    name?: string,
  ): Promise<HikvisionResponse> {
    // NOTE: DS-K1T-series access control terminals (confirmed on DS-K1T321MFWX,
    // firmware V3.9.2) do NOT support the generic Intelligent/FDLib "picture"
    // upload used by facial-recognition cameras. The working endpoint for these
    // access control terminals is `PUT /ISAPI/Intelligent/FDLib/FDSetUp`, using a
    // multipart/form-data body with named parts (not multipart/mixed with
    // positional parts). The employeeNo must already exist as a user
    // (createUser/UserInfo/SetUp) before this call, or the device responds with
    // subStatusCode "employeeNoNotExist".
    const boundary = `----ISHIELDBoundary${Date.now()}${Math.random().toString(36).slice(2)}`;
    const faceInfo = JSON.stringify({
      faceLibType: "blackFD",
      FDID,
      FPID: employeeNo,
      name: name || employeeNo,
    });
    const imgBuffer = Buffer.from(
      base64Jpeg.replace(/^data:image\/\w+;base64,/, ""),
      "base64",
    );
    const bodyBuffer = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="FaceDataRecord"\r\nContent-Type: application/json\r\n\r\n${faceInfo}\r\n`,
      ),
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="img"; filename="${employeeNo}.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
      ),
      imgBuffer,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    // The real DS-K1T321MFWX device (accessed over an ngrok tunnel in this
    // deployment) intermittently rejects this call with a 401 or an empty
    // 503 body even when credentials and payload are correct — a transient
    // digest-auth/tunnel-latency race observed directly against production
    // hardware. A short retry-with-backoff makes face enrollment reliable
    // without masking a genuinely wrong device response.
    let lastRes: HikvisionResponse | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 700 * attempt));
      lastRes = await this._requestMultipart(
        "PUT",
        "/ISAPI/Intelligent/FDLib/FDSetUp?format=json",
        `multipart/form-data; boundary=${boundary}`,
        bodyBuffer,
      );
      if (lastRes.status === 200) return lastRes;
      // Only retry on transient-looking failures (auth race / empty body).
      const isTransient =
        lastRes.status === 401 ||
        lastRes.status === 503 ||
        (lastRes.status >= 500 && Object.keys(lastRes.data || {}).length === 0);
      if (!isTransient) return lastRes;
    }
    return lastRes as HikvisionResponse;
  }

  /** Like _request but accumulates raw Buffer chunks — needed for binary responses (face images). */
  _binaryRequest(
    method: string,
    reqPath: string,
    body: unknown = null,
  ): Promise<{ status: number; buffer: Buffer; contentType: string }> {
    return new Promise((resolve, reject) => {
      const transport = this.protocol === "https" ? https : http;
      const bodyStr = body ? JSON.stringify(body) : "";
      const baseHeaders: Record<string, string | number> = {
        "Content-Type": "application/json",
        Accept: "*/*",
      };
      if (bodyStr) baseHeaders["Content-Length"] = Buffer.byteLength(bodyStr);
      const options = {
        hostname: this.host, port: this.port, path: reqPath, method,
        timeout: this.timeout, rejectUnauthorized: false,
        headers: { ...baseHeaders },
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const collectBuffer = (res: any) =>
        new Promise<{ status: number; buffer: Buffer; contentType: string }>((r) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: unknown) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c as string)));
          res.on("end", () => r({
            status: res.statusCode ?? 0,
            buffer: Buffer.concat(chunks),
            contentType: String(res.headers?.["content-type"] ?? ""),
          }));
        });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const req1 = transport.request(options, (res1: any) => {
        if (res1.statusCode === 401) {
          const wwwAuth = res1.headers["www-authenticate"];
          if (!wwwAuth) return reject(new Error("No WWW-Authenticate header"));
          res1.resume();
          const authParams = this._parseWWWAuth(Array.isArray(wwwAuth) ? wwwAuth[0] : wwwAuth);
          const authHeader = this._buildDigestAuth(method, reqPath, authParams);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const req2 = transport.request(
            { ...options, headers: { ...baseHeaders, Authorization: authHeader } },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (res2: any) => { collectBuffer(res2).then(resolve).catch(reject); },
          );
          req2.on("error", reject);
          req2.on("timeout", () => { req2.destroy(); reject(new Error("Request timed out")); });
          if (bodyStr) req2.write(bodyStr);
          req2.end();
        } else {
          collectBuffer(res1).then(resolve).catch(reject);
        }
      });
      req1.on("error", reject);
      req1.on("timeout", () => { req1.destroy(); reject(new Error("Request timed out")); });
      if (bodyStr) req1.write(bodyStr);
      req1.end();
    });
  }

  /**
   * Read the stored face image, retaining safe response metadata for a
   * read-only diagnostic when the terminal cannot return a JPEG.
   */
  async readFacePictureDiagnostic(
    employeeNo: string,
    FDID = "1",
  ): Promise<FacePictureReadback> {
    // DS-K1T face picture endpoint uses FPID (not EmployeeNo) as the query param.
    // The response is multipart/form-data — first part is JSON metadata, second part
    // is the raw JPEG binary. We extract the JPEG from the multipart body.
    try {
      const r = await this._binaryRequest(
        "GET",
        `/ISAPI/Intelligent/FDLib/${FDID}/picture?FPID=${encodeURIComponent(employeeNo)}&format=json`,
      );
      const result: FacePictureReadback = {
        status: r.status,
        contentType: r.contentType,
        byteLength: r.buffer.length,
        reason: "",
      };
      if (r.status !== 200) {
        result.reason = `terminal returned HTTP ${r.status}`;
        return result;
      }
      if (r.buffer.length < 200) {
        result.reason = `response body was too small (${r.buffer.length} bytes)`;
        return result;
      }

      if (r.contentType.includes("multipart")) {
        // Extract the boundary from Content-Type header, e.g. multipart/form-data; boundary=<bnd>
        const boundaryMatch = r.contentType.match(/boundary=([^;]+)/i);
        const boundary = boundaryMatch ? boundaryMatch[1].trim() : null;
        if (!boundary) {
          result.reason = "multipart response did not include a boundary";
          return result;
        }
        // Split on the boundary and find the part with an image content-type.
        const raw = r.buffer.toString("binary");
        const parts = raw.split(`--${boundary}`);
        for (const part of parts) {
          if (part.includes("image/") || part.includes("application/octet")) {
            // Find the blank line separating headers from body.
            const bodyStart = part.indexOf("\r\n\r\n");
            if (bodyStart !== -1) {
              const partBody = part.slice(bodyStart + 4);
              const jpegStr = partBody.endsWith("\r\n")
                ? partBody.slice(0, -2)
                : partBody;
              const buf = Buffer.from(jpegStr, "binary");
              // JPEG starts with FF D8.
              if (buf[0] === 0xff && buf[1] === 0xd8 && buf.length > 200) {
                return { ...result, reason: "face image read successfully", photo: buf };
              }
            }
          }
        }
        result.reason = "multipart response did not contain a valid JPEG image part";
        return result;
      }

      // Plain binary response (some firmware versions)
      if (r.contentType.includes("image") || r.contentType.includes("octet")) {
        if (r.buffer[0] === 0xff && r.buffer[1] === 0xd8) {
          return { ...result, reason: "face image read successfully", photo: r.buffer };
        }
        result.reason = "binary response did not start with a JPEG signature";
        return result;
      }
      result.reason = `unsupported content type "${r.contentType || "(missing)"}"`;
      return result;
    } catch (error) {
      return {
        reason: `request failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Backward-compatible image-only helper for existing callers.
   */
  async downloadFacePicture(employeeNo: string, FDID = "1"): Promise<Buffer | undefined> {
    const result = await this.readFacePictureDiagnostic(employeeNo, FDID);
    return result.photo;
  }

  async ping(): Promise<boolean> {
    try {
      const res = await this.getDeviceInfo();
      return res.status === 200;
    } catch {
      return false;
    }
  }
}
