import FilterRecommendedVideos from '../../../components/FilterVideos/FilterRecommendedVideos';
import DomEventHandler from '../DomEventHandler';
import getVideoIdAndTypeFromContainer from '../../../utils/getVideoIdAndTypeFromContainer';
import getVideoIdFromVideoContainer from '../../../utils/getVideoIdFromVideoContainer';
import ReactRenderer from '../../../utils/ReactRenderer';
import triggerEvent from '../../../utils/triggerEvent';
import randomString from '../../../utils/randomString';
import RootElement from '../../../components/RootElement';
import { getChannelNames, getIsMusicChannel, getVideoDuration, getVideoTitle } from './extraction';
import './FilterRecommendedVideosService.css';


export default class FilterRecommendedVideosService {
    constructor({ videoOpenService }) {
        this.api = null;
        this.videoOpenService = videoOpenService;

        this.filterRenderer = new ReactRenderer({
            id: 'yt-extension-filter-recommended-videos-root',
            beforeSelector: '#related,#items',
        });
        this.filterRenderDomEventHandler = new DomEventHandler({
            elementsGetter: FilterRecommendedVideosService.getFilterBaseElement,
            onChange: this.onFilterBaseElementChange.bind(this),
            timeout: 5000,
            notFoundTimeout: 200,
        });
        this.videoContainersDomEventHandler = new DomEventHandler({
            elementsExists: FilterRecommendedVideosService.getVideoContainersSame,
            elementsGetter: FilterRecommendedVideosService.getVideoContainers,
            changeDetector: FilterRecommendedVideosService.videoContainersDiffer,
            onChange: this.onVideoContainersChange.bind(this),
            triggerEventOnRunChange: true,
            timeout: 200,
        });

        this.isRunning = false;
        this.filter = {
            isWatched: null,
            isActive: null,
            isOpen: null,
            channels: [],
            type: null,
            title: null,
        };

        this.channels = [];
        this.channelsChangedEventName = `FilterRecommendedVideosService.${randomString()}.channels_changed`;

        this.actions = {
            isLoadVideos: false,
            sorting: [],
        };

        this.onUserStateOfVideoChanged = this.onUserStateOfVideoChanged.bind(this);
        this.onVideoOpenStateChanged = this.onVideoOpenStateChanged.bind(this);
        this.onFilterChange = this.onFilterChange.bind(this);
        this.onActionsChange = this.onActionsChange.bind(this);
    }

    start() {
        if (this.isRunning) {
            return;
        }

        this.subscribe();
        this.filterRenderDomEventHandler.start();
        this.videoContainersDomEventHandler.start();

        this.isRunning = true;
    }

    stop() {
        this.unsubscribe();
        this.filterRenderDomEventHandler.start();
        this.videoContainersDomEventHandler.start();

        this.isRunning = false;
    }

    setApiHandler(api) {
        this.api = api;

        if (this.isRunning) {
            this.subscribe();
            this.filterLastContainers();
        }
    }

    subscribe() {
        if (this.api) {
            this.api.addUpdateUserStateOfVideosEventListener(this.onUserStateOfVideoChanged);
            this.videoOpenService.addOpenChangedEventListener(this.onVideoOpenStateChanged);
        }
    }

    unsubscribe() {
        this.api?.removeUpdateUserStateOfVideosEventListener(this.onUserStateOfVideoChanged);
        this.videoOpenService.removeOpenChangedEventListener(this.onVideoOpenStateChanged);
    }

    static getFilterBaseElement() {
        const sibling = document.querySelector(
            'ytd-watch-flexy > #columns > #secondary > #secondary-inner > #related > ytd-watch-next-secondary-results-renderer > #items'
        ) || document.querySelector('ytd-watch-flexy > #columns > #secondary > #secondary-inner > #related');
        return sibling && sibling.parentElement;
    }

    onFilterBaseElementChange({ currentElements: baseElement }) {
        if (baseElement) {
            this.filterRenderer.render(
                RootElement(FilterRecommendedVideos, {
                    eventProvider: this,
                    onFilterChange: this.onFilterChange,
                    onActionsChange: this.onActionsChange,
                }),
                baseElement,
            );
        } else {
            this.filterRenderer.unmount();
        }
    }

    static isVideoIdUpToDate({ container, videoId }) {
        const currentVideoId = getVideoIdFromVideoContainer(container);
        return currentVideoId === videoId;
    }

    static getVideoContainersSame(last) {
        if (!last) {
            return false;
        }

        const { domContainers, timestamp, videoContainers } = last;
        const randomIndex = Math.floor(Math.random() * videoContainers.length);
        return (
            Date.now() > timestamp + 5000 &&
            domContainers.every(({ domContainer, childrenCount }) => (
                domContainer instanceof Node &&
                domContainer.childElementCount === childrenCount &&
                !document.contains(domContainer)
            )) &&
            videoContainers.length !== 0 &&
            FilterRecommendedVideosService.isVideoIdUpToDate(videoContainers[randomIndex])
        );
    }

    static getVideoContainersContainers() {
        return Array.from(document.querySelectorAll('#items > ytd-item-section-renderer > #contents'));
    }

    static getVideoContainers() {
        const domContainers = FilterRecommendedVideosService.getVideoContainersContainers();
        const videoContainers = domContainers.flatMap(c => Array.from(c.querySelectorAll(
            'ytd-compact-video-renderer,ytd-compact-playlist-renderer,ytd-compact-movie-renderer,yt-lockup-view-model',
        ))).map(container => {
            const { videoId, type } = getVideoIdAndTypeFromContainer(container);
            return {
                videoId,
                channelNames: getChannelNames(container),
                isMusicChannel: getIsMusicChannel(container),
                type,
                title: getVideoTitle(container),
                duration: getVideoDuration(container),
                container,
            };
        }) || [];
        return {
            domContainers: domContainers.map(domContainer => ({
                domContainer,
                childrenCount: domContainer.childElementCount,
            })),
            timestamp: Date.now(),
            videoContainers,
        };
    }

    static videoContainersDiffer(current, last) {
        if (current === last) {
            return false;
        }
        if (!current || !last) {
            return current !== last;
        }
        const { videoContainers: newContainers } = current;
        const { videoContainers: oldContainers } = last;
        return (
            newContainers.length !== oldContainers.length ||
            newContainers.some(({ videoId, channelName, isMusicChannel, container }, i) => {
                const oldContainer = oldContainers[i];
                return (
                    videoId !== oldContainer.videoId ||
                    channelName !== oldContainer.channelName ||
                    isMusicChannel !== oldContainer.isMusicChannel ||
                    container !== oldContainer.container
                );
            })
        );
    }

    onUserStateOfVideoChanged({ detail: { videoIds } }) {
        this.filterLastContainers(videoIds);
    }

    onVideoOpenStateChanged({ detail: { closedVideoIds, openedVideoIds } }) {
        this.filterLastContainers(new Set([
            ...closedVideoIds,
            ...openedVideoIds,
        ]));
    }

    onFilterChange(filter) {
        Object.assign(this.filter, filter);
        this.filterLastContainers();
    }

    filterLastContainers(videoIds = null) {
        this.filterContainers(this.videoContainersDomEventHandler.currentElements, null, videoIds);
    }

    onVideoContainersChange({ currentElements, lastElements }) {
        this.filterContainers(currentElements, lastElements);
        this.sortContainers(currentElements, lastElements);
        this.updateChannels(currentElements?.videoContainers || []);
    }

    filterContainers(currentElements, lastElements, videoIds = null) {
        if (!this.api || !currentElements) {
            return;
        }

        const { videoContainers } = currentElements;
        if (lastElements) {
            lastElements.videoContainers
                .map(({ container }) => container)
                .filter((container, i) => (
                    container !== videoContainers[i] || !videoContainers.some(vc => vc.container !== container)
                ))
                .forEach(container => {
                    delete container.dataset.ytExtensionHidden;
                });
        }

        const videoContainersToUpdate = videoIds ?
            videoContainers.filter(({ videoId }) => videoIds.has(videoId)) : videoContainers;
        videoContainersToUpdate
            .forEach(videoContainer => {
                const filter = !!this.isFiltered(videoContainer);
                videoContainer.container.dataset.ytExtensionHidden = filter.toString();
            });
    }

    /**
     * Checks if video has to be filtered.
     * @param {Node} container DOM element which contains all elements of a video
     * @returns {boolean} returns true if container should not be visable
     */
    isFiltered(videoContainer) {
        const videoUserState = this.api.getVideoUserStateWithSourcesData(videoContainer.videoId);
        return (
            this.isWatchedFiltered(videoUserState) ||
            this.isActiveFiltered(videoUserState) ||
            this.isOpenFiltered(videoContainer) ||
            this.isChannelFiltered(videoContainer) ||
            this.isTypeFiltered(videoContainer) ||
            this.isTitleFiltered(videoContainer)
        );
    }

    isWatchedFiltered(videoUserState) {
        const videoIsWatched = videoUserState && typeof videoUserState.isWatched === 'boolean' ?
            videoUserState.isWatched : false;
        return this.filter.isWatched !== null && this.filter.isWatched !== videoIsWatched;
    }

    isActiveFiltered(videoUserState) {
        if (this.filter.isActive === null || !videoUserState || !videoUserState.sources) {
            return false;
        }
        return this.filter.isActive ?
            videoUserState.sources.every(vus => !vus.isActive) :
            videoUserState.sources.some(vus => vus.isActive);
    }

    isOpenFiltered({ videoId }) {
        return (
            this.filter.isOpen !== null
            && videoId
            && !!this.filter.isOpen !== !!this.videoOpenService.isVideoOpenFromCache(videoId).length
        );
    }

    isChannelFiltered({ channelNames, isMusicChannel }) {
        if (!this.filter.channels || !this.filter.channels.length) {
            return false;
        }
        return !this.filter.channels.some(c => channelNames.includes(c.channelName) && c.isMusicChannel === isMusicChannel);
    }

    isTypeFiltered({ type }) {
        if (this.filter.type === null) {
            return false;
        }
        return this.filter.type !== type;
    }

    isTitleFiltered({ title }) {
        if (this.filter.title === null) {
            return false;
        }
        return !title.toLowerCase().includes(this.filter.title.toLowerCase());
    }

    onActionsChange(actions) {
        Object.assign(this.actions, actions);
        if ('sorting' in actions) {
            this.sortLastContainers();
        }
        this.handleLoadVideos();
    }

    sortLastContainers() {
        this.sortContainers(this.videoContainersDomEventHandler.currentElements, null);
    }

    sortContainers(currentElements, lastElements) {
        if (lastElements) {
            lastElements.videoContainers.forEach(({ container }) => {
                container.style.removeProperty('order');
            });
        }

        if (!currentElements) {
            return;
        }

        if (!this.actions.sorting.length) {
            currentElements.videoContainers.forEach(({ container }) => {
                container.style.removeProperty('order');
            });
            return;
        }

        const videoContainers = Array.from(currentElements.videoContainers);
        videoContainers.sort((a, b) => this.compareContainers(a, b));
        videoContainers.forEach(({ container }, index) => container.style.order = index.toString());
    }

    compareContainers(a, b) {
        for (const sortValue of this.actions.sorting) {
            const [sortType, sortDirection] = sortValue.split('_');

            let compareValue;
            switch (sortType) {
                case 'title':
                    compareValue = FilterRecommendedVideosService.compareTitle(a, b);
                    break;
                case 'channel':
                    compareValue = FilterRecommendedVideosService.compareChannelNames(a, b);
                    break;
                case 'duration':
                    compareValue = FilterRecommendedVideosService.compareDuration(a, b);
                    break;
                case 'type':
                    compareValue = FilterRecommendedVideosService.compareType(a, b);
                    break;
            }

            if (compareValue === 0) {
                continue;
            }

            if (sortDirection === 'desc') {
                compareValue = compareValue * -1;
            }
            return compareValue;
        }
    }

    static compareTitle({ title: a }, { title: b }) {
        return a.localeCompare(b);
    }

    static compareChannelNames({ channelNames: a }, { channelNames: b }) {
        const aKey = a.toSorted((x, y) => x.localeCompare(y)).join(' | ');
        const bKey = b.toSorted((x, y) => x.localeCompare(y)).join(' | ');
        return aKey.localeCompare(bKey);
    }

    static compareDuration({ duration: a }, { duration: b }) {
        if (!a && !b) return 0;
        if (!a) return 1;
        if (!b) return -1;
        return a.localeCompare(b);
    }

    static compareType({ type: a }, { type: b }) {
        const valueA = FilterRecommendedVideosService.getTypeOrderValue(a);
        const valueB = FilterRecommendedVideosService.getTypeOrderValue(b);
        return valueA - valueB;
    }

    static getTypeOrderValue(type) {
        switch (type) {
            case 'short':
                return 1;
            case 'video':
                return 2;
            case 'playlist':
                return 3;
            case 'movie':
                return 4;
            default:
                return 5;
        }
    }

    handleLoadVideos() {
        const loadVideosClassName = 'yt-extension-load-recommanded-videos';
        const containers = FilterRecommendedVideosService.getVideoContainersContainers();
        containers.forEach(container => {
            if (this.actions.isLoadVideos) {
                container?.classList.add(loadVideosClassName);
            } else {
                container?.classList.remove(loadVideosClassName);
            }
        });
    }

    updateChannels(videoContainers) {
        if (!videoContainers) {
            videoContainers = [];
        }
        const channels = videoContainers.reduce((map, container) => {
            container.channelNames.forEach(channelName => {
                const key = `${channelName}|${container.isMusicChannel}`;
                if (!map.has(key)) {
                    map.set(key, {
                        ...container,
                        channelName,
                        count: 0,
                    });
                }
                map.get(key).count++;
            });
            return map;
        }, new Map());

        this.channels = Array.from(channels.values());
        triggerEvent(this.channelsChangedEventName, { channels: this.channels });
    }

    getFilter() {
        return {
            ...this.filter,
        };
    }

    getChannels() {
        return [...this.channels];
    }

    getActions() {
        return {
            ...this.actions,
        };
    }

    addChannelsChangedEventListener(callback) {
        document.addEventListener(this.channelsChangedEventName, callback);
    }

    removeChannelsChangedEventListener(callback) {
        document.removeEventListener(this.channelsChangedEventName, callback);
    }
}