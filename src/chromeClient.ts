import type { AppError, BackgroundRequest, BackgroundResponse } from "./types";

export async function sendMessage<T>(request: BackgroundRequest): Promise<T> {
  const response = await chrome.runtime.sendMessage(request) as BackgroundResponse<T>;

  if (!response.ok) {
    throw toError(response.error);
  }

  return response.data;
}

function toError(error: AppError): Error {
  const result = new Error(error.message);
  if (error.detail) {
    result.stack = error.detail;
  }
  return result;
}
