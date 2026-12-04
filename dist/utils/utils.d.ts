import { AxiosRequestConfig } from 'axios';
declare class Utils {
    /**
     * Converts an image file to base64 encoding.
     * @param {any} image - The image to convert.
     * @returns {Promise<string>} - The base64-encoded image.
     */
    imageFileToBase64(image: any): Promise<any>;
    /**
     * Sleeps for a specified number of milliseconds.
     * @param {number} ms - The number of milliseconds to sleep.
     * @returns {Promise<void>} - A Promise that resolves after sleeping.
     */
    sleep(ms: number): Promise<unknown>;
    /**
     * Clears unwanted characters and whitespace from a string.
     * @param {string} value - The input string to clear.
     * @returns {string} - The cleaned string.
     */
    clearString(value: string): string;
    /**
     * Converts a formatted currency string to a decimal number.
     * @param {string} value - The currency string to convert.
     * @returns {number} - The decimal representation of the currency.
     */
    convertStringToDecimal(value: string): number;
    /**
     * Removes diacritics (accents) from a string.
     * @param {string} str - The input string with diacritics.
     * @returns {string} - The string with diacritics removed.
     */
    removeAccents(str: string): string;
    /**
     * Sends an HTTP request using Axios.
     * @param {string} url - The URL to send the request to.
     * @param {string} [method='POST'] - The HTTP method (default is POST).
     * @param {object} [header] - The request headers.
     * @param {object} [body] - The request body.
     * @returns {Promise<any>} - A Promise that resolves with the response data.
     */
    request(url: string, method?: AxiosRequestConfig['method'], header?: AxiosRequestConfig['headers'], body?: unknown): Promise<any>;
    /**
     * Sends an HTTP request to a specified URL using the provided method, headers, and body.
     * @param {string} url - The URL to send the request to.
     * @param {string} [method] - The HTTP method (default is POST).
     * @param {object} [header] - The request headers.
     * @param {object} [body] - The request body.
     * @returns {Promise<void>}
     */
    webhook(url: string, method: AxiosRequestConfig['method'], header: AxiosRequestConfig['headers'] | null, body: unknown): Promise<void>;
}
declare const _default: Utils;
export default _default;
