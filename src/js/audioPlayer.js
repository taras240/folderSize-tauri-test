

import { ui } from "../main.js";
import { getConfig, saveSettingProperty } from "./config.js";
import { VOLUME_PRESETS } from "./enums/volumePresets.js";
import { isAudio } from "./functions/fileFormats.js";
import { getFolderItems } from "./functions/listFuncs.js";
import { getMetaData } from "./functions/metaData/metaData.js";

import { convertFileSrc } from '@tauri-apps/api/core';
import { formatSongDuration } from "./functions/timeFormat.js";
import { fromHtml } from "./functions/html.js";

export class Player {
    isShuffle = false;
    getCurrentlyPlayed() {
        return this.playlist?.[this.playlistIndex];
    }
    getCurrentFolderPath() {
        const curFile = this.getCurrentlyPlayed();
        const curFolder = curFile?.path?.replace(/[\\\/][^\\\/]+$/gi, "");
        return curFolder;
    }

    constructor() {
        this.initElements();
        this.addEvents();
        this.setElementsValues();
        this.applyConfig();

    }
    async applyConfig() {
        const config = await getConfig();
        const volume = config.audioVolume ?? 1;
        const isShuffle = config.isShuffle ?? false;
        this.setVolume(volume)
        this.isShuffle = isShuffle;
    }
    initElements() {
        const $ = (selector) => playerContainer.querySelector(selector);

        this.audio = document.querySelector("#audio-player");
        this.audio.crossOrigin = "anonymous";
        this.spectrumCanvas = document.querySelector(".spectrum-analyzer");

        const playerContainer = document.querySelector(".audio__container");

        this.playerElements = {
            container: playerContainer,
            title: $(".audio__title"),
            seekbar: $(".audio__seekbar"),
            seekbarContainer: $(".audio__seekbar-container"),
            elapsedTime: $(".audio__seekbar-elapsed"),
            duration: $(".audio__seekbar-duration"),
            playButton: $("#audio__play-button"),
            nextButton: $("#audio__next-button"),
            prevButton: $("#audio__prev-button"),
            volumeButton: $("#audio__mute-button"),
            volumeBar: $("#audio-volume-slider"),
            currentListButton: $("#audio__current-list"),
            shuffleButton: $("#audio__shuffle-button"),
        };
        this.initSpectrumAnalyzer();
    }
    initSpectrumAnalyzer() {
        if (!this.spectrumCanvas) return;

        this.spectrumContext = this.spectrumCanvas.getContext("2d");
        this.spectrumData = null;
        this.spectrumAnimationFrame = null;

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            this.spectrumCanvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
            this.spectrumCanvas.height = Math.max(1, Math.round(this.playerElements.container.offsetHeight * dpr));
            this.spectrumCanvas.style.width = `${window.innerWidth}px`;
            this.spectrumCanvas.style.height = `${this.playerElements.container.offsetHeight}px`;
            this.spectrumContext.setTransform(dpr, 0, 0, dpr, 0, 0);
        };

        resize();
        window.addEventListener("resize", resize);
        this.drawSpectrum();
    }
    ensureSpectrumAudioGraph() {
        if (this.spectrumSource) {
            if (this.audioContext?.state === "suspended") {
                this.audioContext.resume().catch(() => { });
            }
            return;
        }

        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;

        try {
            this.audioContext = new AudioContext();
            this.spectrumAnalyser = this.audioContext.createAnalyser();
            this.spectrumAnalyser.fftSize = 4096;
            this.spectrumAnalyser.smoothingTimeConstant = 0.68;
            this.spectrumData = new Uint8Array(this.spectrumAnalyser.frequencyBinCount);
            this.spectrumSource = this.audioContext.createMediaElementSource(this.audio);
            this.spectrumSource.connect(this.spectrumAnalyser);
            this.spectrumAnalyser.connect(this.audioContext.destination);
        } catch (error) {
            console.warn("Spectrum analyzer audio graph could not be created:", error);
        }
    }
    drawSpectrum() {
        if (!this.spectrumCanvas || !this.spectrumContext) return;

        const context = this.spectrumContext;
        const width = window.innerWidth;
        const height = this.playerElements.container.offsetHeight;
        const now = performance.now();
        const deltaSeconds = this.spectrumLastFrameTime
            ? Math.min((now - this.spectrumLastFrameTime) / 1000, 0.1)
            : 1 / 60;
        this.spectrumLastFrameTime = now;
        context.clearRect(0, 0, width, height);

        if (this.spectrumAnalyser && this.spectrumData && this.isPlayed && !this.audio.paused) {
            this.spectrumAnalyser.getByteFrequencyData(this.spectrumData);

            const accent = getComputedStyle(document.documentElement)
                .getPropertyValue("--accent-color")
                .trim() || "rgb(15, 108, 189)";
            const barCount = Math.max(24, Math.min(72, Math.floor(width / 18)));
            const visibleBarCount = Math.max(24, barCount - 6);
            const baseline = height;
            const maxHeight = height;
            const minFrequency = 50;
            const maxFrequency = Math.min(14000, this.audioContext.sampleRate / 2);
            const frequencyRange = maxFrequency / minFrequency;
            const binFrequency = this.audioContext.sampleRate / this.spectrumAnalyser.fftSize;
            const waveHeights = [];
            if (this.spectrumLevels?.length !== visibleBarCount) {
                this.spectrumLevels = new Float32Array(visibleBarCount);
            }

            context.save();
            context.globalAlpha = 0.09;
            context.fillStyle = accent;

            for (let index = 0; index < visibleBarCount; index++) {
                const bandStart = minFrequency * Math.pow(frequencyRange, index / visibleBarCount);
                const bandEnd = minFrequency * Math.pow(frequencyRange, (index + 1) / visibleBarCount);
                const firstBin = Math.min(this.spectrumData.length - 1, Math.floor(bandStart / binFrequency));
                const lastBin = Math.min(
                    this.spectrumData.length,
                    Math.max(firstBin + 1, Math.ceil(bandEnd / binFrequency))
                );
                let bandTotal = 0;
                for (let bin = firstBin; bin < lastBin; bin++) {
                    bandTotal += this.spectrumData[bin];
                }

                const bandAverage = bandTotal / (lastBin - firstBin);
                const frequencyBalance = 0.62 + (index / (visibleBarCount - 1)) * 0.9;
                const level = Math.min(1, Math.pow(bandAverage / 255, 0.72) * frequencyBalance);
                const targetHeight = Math.max(2, level * maxHeight);
                const barHeight = Math.max(targetHeight, this.spectrumLevels[index] - 120 * deltaSeconds);
                this.spectrumLevels[index] = barHeight;
                waveHeights.push(barHeight);
            }

            const step = width / visibleBarCount;
            context.beginPath();
            context.moveTo(0, baseline - waveHeights[0]);
            context.lineTo(step / 2, baseline - waveHeights[0]);
            for (let index = 1; index < visibleBarCount; index++) {
                const previousX = (index - 0.5) * step;
                const currentX = (index + 0.5) * step;
                const previousHeight = waveHeights[index - 1];
                const currentHeight = waveHeights[index];
                context.quadraticCurveTo(
                    previousX,
                    baseline - previousHeight,
                    (previousX + currentX) / 2,
                    baseline - (previousHeight + currentHeight) / 2
                );
            }
            context.lineTo(
                (visibleBarCount - 0.5) * step,
                baseline - waveHeights[visibleBarCount - 1]
            );
            context.lineTo(width, baseline - waveHeights[visibleBarCount - 1]);
            context.lineTo(width, baseline);
            context.lineTo(0, baseline);
            context.closePath();
            context.fill();
            context.restore();
        }

        this.spectrumAnimationFrame = requestAnimationFrame(() => this.drawSpectrum());
    }
    addEvents() {
        ["play", "pause", "ended"].forEach(eventName => {
            this.audio.addEventListener(eventName, () => ui.updateAudioItemPlayButtons());
        });

        const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
        const onMouseOverProgress = (event, progressFunc) => {
            const container = event.currentTarget;
            const hintElement = container.querySelector(".control__progressbar-hint");
            const width = container.offsetWidth;
            const posX = event.offsetX;

            let progress = ((posX / width) * 100);

            progress = clamp(progress, 0, 100);

            const hintText = progressFunc ? progressFunc(progress) : `${~~progress}%`;
            hintElement.innerText = hintText;
            container.style.setProperty("--mouse-x", `${posX}px`);
        }
        const getSeekValue = (event, seekElement, min = 0, max = 1) => {
            const mouseX = event.clientX;
            const seekbarX = seekElement.getBoundingClientRect().left;
            const posX = mouseX - seekbarX;
            const seekbarWidth = seekElement.offsetWidth;
            const targetVolume = posX / seekbarWidth;
            const normalizedVolume = clamp(targetVolume, min, max);
            return normalizedVolume;

        }
        const onMouseWheelVolume = (event) => {
            event.preventDefault();
            const step = 1 / 20;
            const delta = event.deltaY < 0 ? step : -step;
            this.setVolume(this.audio.volume + delta);
        };

        const seekHintFormat = (percentage) => {
            const { duration } = this.audio;
            if (!duration) return '--:--';
            const posSec = parseInt(duration * percentage / 100);
            const mins = parseInt(posSec / 60);
            const secs = posSec - mins * 60;
            return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
        }
        this.playerElements.playButton.addEventListener("click", () => {
            this.isPlayed ? this.pause() : this.resume();
        });
        this.playerElements.nextButton.addEventListener("click", () => {
            this.playNext();
        });
        this.playerElements.prevButton.addEventListener("click", () => {
            this.playPrevious();
        });
        this.playerElements.shuffleButton.addEventListener("click", (event) => {
            this.isShuffle = !this.isShuffle;
            saveSettingProperty({ property: "isShuffle", value: this.isShuffle })
            event.currentTarget.classList.toggle("active", this.isShuffle);
        })
        this.playerElements.seekbarContainer.addEventListener("click", (event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const posX = event.clientX - rect.left;
            const seekbarWidth = event.currentTarget.offsetWidth;
            const targetProgress = posX / seekbarWidth;
            this.goToPosition(targetProgress);
        });

        this.playerElements.seekbarContainer.addEventListener("mousemove", (event) => onMouseOverProgress(event, seekHintFormat));

        this.playerElements.volumeButton.addEventListener("click", (event) => {
            this.toggleVolumeMode();
        })
        this.playerElements.volumeBar.addEventListener("mousemove", onMouseOverProgress);
        this.playerElements.container.addEventListener("wheel", onMouseWheelVolume);

        this.playerElements.volumeBar.addEventListener("mousedown", (event) => {
            const seekElement = event.currentTarget;

            const onMouseMove = (event) => {
                const value = getSeekValue(event, seekElement);
                this.setVolume(value);
            };

            const onMouseUp = (e) => {
                const value = getSeekValue(e, seekElement);
                this.setVolume(value);

                document.removeEventListener("mousemove", onMouseMove);
            };

            onMouseMove(event);

            document.addEventListener("mousemove", onMouseMove);
            document.addEventListener("mouseup", onMouseUp, { once: true });
        });
        this.playerElements.currentListButton.addEventListener("click", () => {
            ui.openNowPlayingPlaylist();
        })

        this.audioEndedHandler = () => this.playNext();
    }
    setElementsValues() {
        this.playerElements.container.classList.toggle("hidden", !this.getCurrentlyPlayed());
        this.playerElements.shuffleButton.classList.toggle("active", this.isShuffle);
    }
    isSamePlaylist(nextPlaylist = []) {
        const currentPlaylist = this.playlist ?? [];
        if (currentPlaylist.length !== nextPlaylist.length) return false;
        return currentPlaylist.every((item, index) => item?.path === nextPlaylist[index]?.path);
    }
    async createPlaylist({ folderPath, filePath, filesList }) {
        folderPath ??= filePath?.replace(/[\\\/][^\/\\]+$/, "");

        const folderItems = filesList || await getFolderItems(folderPath);
        const playlist = folderItems.filter(item => isAudio(item));
        const playlistChanged = !this.isSamePlaylist(playlist);
        this.playlist = playlist;
        if (playlistChanged) {
            ui.setNowPlayingPlaylist(playlist);
        }
    }
    async openFile(file, filesList) {
        const curFile = this.getCurrentlyPlayed();
        if (curFile && curFile.path === file.path) {
            if (filesList) {
                const nextPlaylist = filesList.filter(item => isAudio(item));
                if (!this.isSamePlaylist(nextPlaylist)) {
                    await this.createPlaylist({ filePath: file.path, filesList });
                    this.playlistIndex = this.playlist.findIndex(item => item.path === file.path);
                }
            }
            this.resume();
        }
        else {
            await this.createPlaylist({ filePath: file.path, filesList })
            this.play(file);
        }
        this.setElementsValues();
    }
    async openUrl(urlItem, items) {
        const curFile = this.getCurrentlyPlayed();
        if (curFile && curFile.url && curFile.url === urlItem.url) {
            this.resume();
        }
        else {
            await this.createPlaylist({ filePath: urlItem.url, filesList: [urlItem], folderPath: "network" })
            this.play(urlItem);
        }
        this.setElementsValues();
    }
    async updatePlayerData(file, doUpdate = true) {

        const updateIntervalMS = 1000;
        this.updateProgressInterval && clearInterval(this.updateProgressInterval);

        const meta = await getMetaData(file, { isAudio: true });
        const { title, artist } = meta;
        const duration = this.audio.duration;

        const updatePlayButton = () => {
            const playIcon = this.playerElements.playButton.querySelector("i.svg-icon");
            playIcon.classList.toggle("play_audio-icon", !this.isPlayed);
            playIcon.classList.toggle("pause_audio-icon", this.isPlayed);

        }
        const updateProgressData = (interval) => {
            interval ??= doUpdate ? updateIntervalMS : 0;
            const elapsed = this.audio.currentTime;
            const elapsedString = formatSongDuration(elapsed);
            this.playerElements.elapsedTime.innerText = elapsedString;
            const progress = 100 * (doUpdate ? elapsed + 0.5 : elapsed) / duration;
            this.playerElements.seekbar.style.setProperty("--transition-duration", `${interval}ms`);
            this.playerElements.seekbar.style.setProperty("--completion", `${progress}%`);
        }
        const updateStaticData = () => {
            this.playerElements.title.innerHTML = "";
            let songTitle = fromHtml("<p></p>");
            if (artist && title) {
                const artistElement = fromHtml(`<span class="bold link">${artist}</span>`);
                artistElement.addEventListener("click", () => {
                    const searchInput = ui.app.querySelector(".search-input");
                    searchInput.value = artist;
                    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
                });
                songTitle.append(artistElement, ` - ${title}`);
                // songTitle = `<span class="bold">${artist}</span> - ${title}`;
            }
            else {
                const titleElement = fromHtml(`<span class="link">${file.normalizedName}</span>`);

                titleElement.addEventListener("click", () => {
                    const searchRequest = file.normalizedName.split("-")[0]?.trim();
                    ui.search(searchRequest)
                })
                songTitle.append(titleElement);
            }
            this.playerElements.title.append(songTitle);
        }

        updateStaticData();
        const durString = formatSongDuration(duration);
        this.playerElements.duration.innerText = durString;

        updateProgressData();
        updatePlayButton();
        if (doUpdate) {
            this.updateProgressInterval && clearInterval(this.updateProgressInterval);
            this.updateProgressInterval = setInterval(() => {
                updateProgressData(updateIntervalMS)
            }, updateIntervalMS)
        }

    }
    toggleVolumeMode() {
        const presetsArray = Object.values(VOLUME_PRESETS);
        const curVolume = this.audio.volume;
        const targetIndx = presetsArray.findIndex(val => val < curVolume);
        if (targetIndx !== -1) {
            this.setVolume(presetsArray[targetIndx])
        }
        else {
            let vol = 0;
            const increaseInterval = setInterval(() => {
                vol = Math.min(vol + 0.05, VOLUME_PRESETS.max);
                this.setVolume(vol);

                if (vol >= VOLUME_PRESETS.max) {
                    clearInterval(increaseInterval);
                }
            }, 10);

        }
    }
    setVolume(targetVolume) {
        targetVolume ??= this.audio.volume;
        targetVolume = targetVolume > 1 ? 1 : targetVolume < 0 ? 0 : targetVolume;

        this.audio.volume = targetVolume;
        this.playerElements.volumeBar.style.setProperty("--completion", `${targetVolume * 1e2}%`);
        saveSettingProperty({ property: "audioVolume", value: targetVolume });
    }
    resume() {
        const file = this.getCurrentlyPlayed();
        this.ensureSpectrumAudioGraph();
        this.audio.play();
        this.isPlayed = true;
        ui.addActiveFile(file);
        this.updatePlayerData(file, true);
    }
    async play(file) {

        file ??= this.getCurrentlyPlayed();
        this.ensureSpectrumAudioGraph();
        const { name, size, modified, readonly, hidden, path, url, fileType } = file;
        this.stop();
        this.playlistIndex = this.playlist.findIndex(file => file.path === path);
        const src = url || convertFileSrc(path);
        this.audio.src = src;
        this.audio.addEventListener('canplay', () => {
            this.audio.play();
            this.isPlayed = true;
            ui.addActiveFile(file);
            this.updatePlayerData(file, true);

        }, { once: true });

        this.audio.removeEventListener('ended', this.audioEndedHandler);
        this.audio.addEventListener('ended', this.audioEndedHandler, { once: true });



    }
    pause() {
        this.updateProgressInterval && clearInterval(this.updateProgressInterval);
        // ui.removeActiveFile(this.playlist[this.playlistIndex]);
        this.audio.pause();
        this.isPlayed = false;
        ui.updateAudioItemPlayButtons();
        this.updatePlayerData(this.getCurrentlyPlayed(), false)
    }
    stop() {
        this.audio.pause();
        this.audio.currentTime = 0;
        this.isPlayed = false;
        this.updateProgressInterval && clearInterval(this.updateProgressInterval);
        ui.removeActiveFile(this.playlist[this.playlistIndex]);
        ui.updateAudioItemPlayButtons();

    }
    playPrevious() {
        this.stop();
        this.playlistIndex--;
        if (this.playlistIndex < 0) {
            this.playlistIndex = this.playlist.length - 1;
        }
        this.play(this.playlist[this.playlistIndex]);
    }
    playNext() {
        // 
        const getNextSongIndex = () => {
            let index = 0;
            const playlistLength = this.playlist?.length ?? 0;
            const curIndex = this.playlistIndex;
            if (this.isShuffle && playlistLength > 1) {
                let random;
                do {
                    random = Math.floor(Math.random() * playlistLength);
                } while (random === curIndex)
                index = random;
            }
            else {
                index = curIndex + 1;
                if (index === playlistLength) {
                    index = 0;
                }
            }

            return index;
        }
        this.stop();
        this.playlistIndex = getNextSongIndex();

        this.play(this.getCurrentlyPlayed());
    }
    async goToPosition(targetProgress) {
        this.pause();
        this.audio.currentTime = this.audio.duration * targetProgress;
        this.updatePlayerData(this.getCurrentlyPlayed(), false);
        // await new Promise(resolve => requestAnimationFrame(resolve));
        setTimeout(() => this.resume(), 25);
    }
}