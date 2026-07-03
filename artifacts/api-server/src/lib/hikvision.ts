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
                resolve({
                  status: res2.statusCode ?? 0,
                  data: this._parseResponseBody(data),
                  raw: data,
                });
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
            resolve({
              status: res1.statusCode ?? 0,
              data: this._parseResponseBody(data),
              raw: data,
            });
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
    const body = {
      CardInfoSearchCond: {
        searchID: Date.now().toString(),
        searchResultPosition,
        maxResults: pageSize,
        EmployeeNoList: [{ employeeNo: employeeNo || "" }],
      },
    };
    return this._request(
      "POST",
      "/ISAPI/AccessControl/CardInfo/Search?format=json",
      body,
    );
  }

  async getAllCards(): Promise<unknown[]> {
    const cards: unknown[] = [];
    let page = 1;
    while (true) {
      const res = await this.searchCards(page, 50);
      const list =
        (res.data?.CardInfoSearch as Record<string, unknown>)?.CardInfo as
          | unknown[]
          | undefined;
      if (!list?.length) break;
      cards.push(...list);
      const total =
        ((res.data?.CardInfoSearch as Record<string, unknown>)
          ?.totalMatches as number) || 0;
      if (cards.length >= total) break;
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
    const body = {
      UserInfoSearchCond: {
        searchID: Date.now().toString(),
        searchResultPosition,
        maxResults: pageSize,
        EmployeeNoList: [{ employeeNo: employeeNo || "" }],
      },
    };
    return this._request(
      "POST",
      "/ISAPI/AccessControl/UserInfo/Search?format=json",
      body,
    );
  }

  async getAllUsers(): Promise<unknown[]> {
    const users: unknown[] = [];
    let page = 1;
    while (true) {
      const res = await this.searchUsers(page, 30);
      const list =
        (res.data?.UserInfoSearch as Record<string, unknown>)?.UserInfo as
          | unknown[]
          | undefined;
      if (!list?.length) break;
      users.push(...list);
      const total =
        ((res.data?.UserInfoSearch as Record<string, unknown>)
          ?.totalMatches as number) || 0;
      if (users.length >= total) break;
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
    major = 0,
    minor = 0,
  }: {
    startTime?: string;
    endTime?: string;
    page?: number;
    pageSize?: number;
    major?: number;
    minor?: number;
  } = {}): Promise<HikvisionResponse> {
    const now = new Date();
    const dayAgo = new Date(now.getTime() - 86400000);
    const start = startTime || dayAgo.toISOString().replace("Z", "+00:00");
    const end = endTime || now.toISOString().replace("Z", "+00:00");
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
    return this._request(
      "PUT",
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
    const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    return this._request("PUT", "/ISAPI/AccessControl/UserInfo/SetUp?format=json", {
      UserInfo: {
        employeeNo: user.employeeNo,
        name: user.name,
        userType: "normal",
        Valid: {
          enable: true,
          beginTime: `${user.startDate || today}T00:00:00`,
          endTime: `${user.endDate || nextYear}T23:59:59`,
        },
      },
    });
  }

  async uploadFaceBase64(
    employeeNo: string,
    base64Jpeg: string,
    FDID = "1",
  ): Promise<HikvisionResponse> {
    const boundary = `BoundaryMixed${Date.now()}`;
    const jsonMeta = JSON.stringify({
      FaceDataRecord: [{ FDID, FPID: employeeNo, faceData: { img: { pictureFormat: "jpg" } } }],
    });
    const imgBuffer = Buffer.from(
      base64Jpeg.replace(/^data:image\/\w+;base64,/, ""),
      "base64",
    );
    const bodyBuffer = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${jsonMeta}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Type: image/jpeg\r\nContent-Length: ${imgBuffer.length}\r\n\r\n`),
      imgBuffer,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return this._requestMultipart(
      "POST",
      `/ISAPI/Intelligent/FDLib/${FDID}/picture?format=json`,
      `multipart/mixed; boundary=${boundary}`,
      bodyBuffer,
    );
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
