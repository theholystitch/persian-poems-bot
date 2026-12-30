import axios, { type AxiosInstance } from "axios";

class HttpClient {
  private client: AxiosInstance;

  constructor(baseURL: string) {
    // proxy: false — an env proxy may be configured (NODE_USE_ENV_PROXY /
    // https_proxy); axios's own proxy handling double-proxies and breaks
    // with a Host-mismatch error. Verified against ganjoor.net (200).
    this.client = axios.create({ baseURL, proxy: false });
  }

  getData = async (endpoint: string, params = {}, headers = {}) => {
    try {
      const response = await this.client.get(endpoint, { params, headers });
      return response.data;
    } catch {
      return null;
    }
  };
}

export default HttpClient;
