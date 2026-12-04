import { ElementHandle } from 'puppeteer';
/**
 * An abstract class to handle common Puppeteer operations.
 */
export declare abstract class PuppeteerHandler {
    private browser;
    private page;
    /**
     * Opens a new Puppeteer browser instance.
     */
    protected openBrowser(): Promise<void>;
    /**
     * Opens a new page in the current browser instance and navigates to the specified URL.
     * @param {string} url - The URL to navigate to.
     */
    protected openPage(url: string): Promise<void>;
    /**
     * Closes the Puppeteer browser instance.
     */
    protected closeBrowser(): Promise<void>;
    /**
     * Closes the current page in the browser.
     */
    protected closePage(): Promise<void>;
    /**
     * Waits for an element matching the given selector to appear in the current page.
     * @param {string} selector - The selector to wait for.
     */
    protected waitForSelector(selector: string): Promise<void>;
    /**
     * Clicks on an element with the specified selector.
     * @param {string} selector - The selector of the element to click.
     */
    protected click(selector: string): Promise<void>;
    /**
     * Gets an element with the specified selector.
     * @param {string} selector - The selector of the element to get.
     * @returns {Promise<ElementHandle<any> | null>} - A Promise that resolves with the ElementHandle or null if not found.
     */
    protected getElement(selector: string): Promise<ElementHandle<any> | null>;
    /**
     * Gets all elements matching the specified selector.
     * @param {string} selector - The selector of the elements to get.
     * @returns {Promise<ElementHandle<any>[]>} - A Promise that resolves with an array of ElementHandles.
     */
    protected getElements(selector: string): Promise<ElementHandle<any>[]>;
    /**
     * Types the specified text into an element with the given selector.
     * @param {string} selector - The selector of the input element.
     * @param {string} text - The text to type.
     */
    protected type(selector: string, text: string): Promise<void>;
}
