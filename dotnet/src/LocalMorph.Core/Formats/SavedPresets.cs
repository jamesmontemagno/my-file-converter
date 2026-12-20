using System.Text.Json;
using System.Text.Json.Serialization;
using LocalMorph.Core.Jobs;

namespace LocalMorph.Core.Formats;

public sealed record SavedPreset(string Id, string Name, string FormatId, ConversionOptions Options)
{
    public static ConversionOptions ReusableOptions(ConversionOptions options) => options with
    {
        TrimStartSeconds = null,
        TrimEndSeconds = null,
        FrameTimeSeconds = null,
        AudioTrack = null,
        SubtitleTrack = null,
        ReplacementAudioPath = null,
        ExternalSubtitlePath = null,
        LoudnessMeasurements = null
    };

    public static SavedPreset FromHistory(string name, HistoryEntry entry)
    {
        if (entry.State != JobState.Completed || entry.Options is null)
            throw new InvalidOperationException("Only successful conversions with saved settings can become presets.");
        var format = FormatCatalog.Find(entry.FormatId);
        if (format is null)
            throw new InvalidOperationException("This conversion's output format is no longer available.");
        return new(Guid.NewGuid().ToString("N"), name.Trim(), entry.FormatId, NormalizeOptions(format, entry.Options));
    }

    private static ConversionOptions NormalizeOptions(OutputFormat format, ConversionOptions options)
    {
        var defaults = ConversionOptions.Default;
        var removeAudio = format.Supports(FormatFeatures.RemoveAudio) && options.RemoveAudio;
        var audioTuning = !removeAudio && format.Supports(FormatFeatures.AudioTuning);
        var measureLoudness = audioTuning && options.MeasureLoudness;
        var trimSilence = audioTuning && format.Category == MediaCategory.Audio && options.TrimSilence;
        var videoFilters = format.Supports(FormatFeatures.VideoFilters);
        var subtitleFeature = options.BurnsSubtitles ? FormatFeatures.BurnSubtitles : FormatFeatures.Subtitles;
        return ReusableOptions(options) with
        {
            Quality = format.Supports(FormatFeatures.Quality) ? options.Quality : defaults.Quality,
            Speed = format.Supports(FormatFeatures.EncodingSpeed) ? options.Speed : defaults.Speed,
            TargetHeight = format.Supports(FormatFeatures.Resolution) ? options.TargetHeight : null,
            FrameRate = format.Supports(FormatFeatures.FrameRate) ? options.FrameRate : null,
            AudioBitrateKbps = audioTuning ? options.AudioBitrateKbps : null,
            VideoBitrateKbps = format.VideoCodec is "h264" or "hevc" ? options.VideoBitrateKbps : null,
            SampleRate = audioTuning ? options.SampleRate : null,
            Channels = audioTuning ? options.Channels : defaults.Channels,
            VolumePercent = audioTuning ? options.VolumePercent : defaults.VolumePercent,
            NormalizeAudio = audioTuning && options.NormalizeAudio,
            MeasureLoudness = measureLoudness,
            TargetLoudness = measureLoudness ? options.TargetLoudness : defaults.TargetLoudness,
            TruePeak = measureLoudness ? options.TruePeak : defaults.TruePeak,
            TrimSilence = trimSilence,
            SilenceThresholdDb = trimSilence ? options.SilenceThresholdDb : defaults.SilenceThresholdDb,
            MinimumSilenceSeconds = trimSilence ? options.MinimumSilenceSeconds : defaults.MinimumSilenceSeconds,
            UseHardwareEncoder = format.Supports(FormatFeatures.HardwareAccel) ? options.UseHardwareEncoder : defaults.UseHardwareEncoder,
            TargetSizeMegabytes = format.Supports(FormatFeatures.TargetSize) ? options.TargetSizeMegabytes : null,
            WavBitDepth = format.Supports(FormatFeatures.WavBitDepth) ? options.WavBitDepth : defaults.WavBitDepth,
            Rotation = format.Supports(FormatFeatures.Rotate) ? options.Rotation : defaults.Rotation,
            RemoveAudio = removeAudio,
            Lossless = format.Supports(FormatFeatures.Lossless) && options.Lossless,
            PlaybackSpeed = format.Supports(FormatFeatures.PlaybackSpeed) ? options.PlaybackSpeed : defaults.PlaybackSpeed,
            KeepAllAudioTracks = !removeAudio && format.Supports(FormatFeatures.MultiAudio) && options.KeepAllAudioTracks,
            Subtitles = format.Supports(subtitleFeature) ? options.Subtitles : defaults.Subtitles,
            CropAspect = videoFilters ? options.CropAspect : null,
            FlipHorizontal = videoFilters && options.FlipHorizontal,
            FlipVertical = videoFilters && options.FlipVertical,
            Deinterlace = videoFilters && options.Deinterlace,
            Denoise = videoFilters && options.Denoise,
            ToneMapToSdr = videoFilters && options.ToneMapToSdr,
            Reverse = format.Supports(FormatFeatures.Effects) && options.Reverse,
            FadeInSeconds = format.Supports(FormatFeatures.Effects) ? options.FadeInSeconds : defaults.FadeInSeconds,
            FadeOutSeconds = format.Supports(FormatFeatures.Effects) ? options.FadeOutSeconds : defaults.FadeOutSeconds,
            AudioDelayMilliseconds = audioTuning ? options.AudioDelayMilliseconds : defaults.AudioDelayMilliseconds
        };
    }

    public string? UnsupportedOption(OutputFormat format)
    {
        var o = Options;
        if (!format.Supports(FormatFeatures.Quality) && o.Quality != 80) return "Quality is not supported by this format.";
        if (!format.Supports(FormatFeatures.Resolution) && o.TargetHeight is not null) return "Resolution is not supported by this format.";
        if (!format.Supports(FormatFeatures.FrameRate) && o.FrameRate is not null) return "Frame rate is not supported by this format.";
        if (!format.Supports(FormatFeatures.EncodingSpeed) && o.Speed != EncodingSpeed.Balanced) return "Encoding speed is not supported by this format.";
        if (!format.Supports(FormatFeatures.AudioTuning) && (o.AudioBitrateKbps is not null || o.SampleRate is not null || o.Channels != ChannelMode.Source || o.VolumePercent != 100 || o.NormalizeAudio || o.MeasureLoudness || o.TrimSilence || o.AudioDelayMilliseconds != 0)) return "Audio settings are not supported by this format.";
        if (!format.Supports(FormatFeatures.WavBitDepth) && o.WavBitDepth != 16) return "Bit depth is not supported by this format.";
        if (!format.Supports(FormatFeatures.Rotate) && o.Rotation != 0) return "Rotation is not supported by this format.";
        if (!format.Supports(FormatFeatures.RemoveAudio) && o.RemoveAudio) return "Removing audio is not supported by this format.";
        if (!format.Supports(FormatFeatures.Lossless) && o.Lossless) return "Lossless mode is not supported by this format.";
        if (!format.Supports(FormatFeatures.PlaybackSpeed) && o.PlaybackSpeed != 1) return "Playback speed is not supported by this format.";
        if (!format.Supports(FormatFeatures.MultiAudio) && o.KeepAllAudioTracks) return "Multiple audio tracks are not supported by this format.";
        if (!format.Supports(FormatFeatures.Subtitles) && o.Subtitles is SubtitleMode.Keep or SubtitleMode.Remove) return "Subtitle settings are not supported by this format.";
        if (!format.Supports(FormatFeatures.BurnSubtitles) && o.Subtitles == SubtitleMode.BurnIn) return "Burned subtitles are not supported by this format.";
        if (!format.Supports(FormatFeatures.VideoFilters) && (o.HasCrop || o.FlipHorizontal || o.FlipVertical || o.Deinterlace || o.Denoise || o.ToneMapToSdr)) return "Video filters are not supported by this format.";
        if (!format.Supports(FormatFeatures.Effects) && (o.Reverse || o.FadeInSeconds != 0 || o.FadeOutSeconds != 0)) return "Effects are not supported by this format.";
        if (format.AudioCodec == "libopus" && o.SampleRate is { } rate && !ConversionOptions.IsOpusSampleRate(rate))
            return $"Opus does not support {rate} Hz. Choose 48 kHz or Same as source.";
        return o.Validate(format);
    }
}

public sealed class SavedPresetStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow
    };
    private readonly string filePath;
    private readonly List<SavedPreset> presets = [];

    public SavedPresetStore(string filePath)
    {
        this.filePath = filePath;
        try
        {
            if (!File.Exists(filePath)) return;
            var loaded = JsonSerializer.Deserialize<List<SavedPreset>>(File.ReadAllText(filePath), JsonOptions)
                ?? throw new JsonException("The preset list is empty.");
            if (loaded.Any(p => p is null || string.IsNullOrWhiteSpace(p.Id) || string.IsNullOrWhiteSpace(p.Name)
                || string.IsNullOrWhiteSpace(p.FormatId) || p.Options is null || p.Options != SavedPreset.ReusableOptions(p.Options))
                || loaded.Select(p => p.Id).Distinct(StringComparer.Ordinal).Count() != loaded.Count
                || loaded.Select(p => p.Name.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != loaded.Count)
                throw new JsonException("The preset list contains invalid or source-specific data.");
            presets.AddRange(loaded);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or NotSupportedException or ArgumentException)
        {
            LoadError = $"Could not load saved presets: {ex.Message}";
        }
    }

    public string? LoadError { get; }
    public IReadOnlyList<SavedPreset> Presets => presets.ToArray();

    public void Add(SavedPreset preset) => Change(list =>
    {
        ValidateName(list, preset.Name, null);
        if (list.Any(p => p.Id == preset.Id)) throw new InvalidOperationException("This preset already exists.");
        list.Add(PrepareForSave(preset));
    });

    public void Rename(string id, string name) => Change(list =>
    {
        var index = Find(list, id);
        ValidateName(list, name, id);
        list[index] = list[index] with { Name = name.Trim() };
    });

    public void Replace(string id, HistoryEntry entry) => Change(list =>
    {
        var index = Find(list, id);
        var replacement = SavedPreset.FromHistory(list[index].Name, entry);
        list[index] = PrepareForSave(replacement with { Id = id });
    });

    public void Remove(string id) => Change(list => list.RemoveAt(Find(list, id)));

    private static SavedPreset PrepareForSave(SavedPreset preset)
    {
        var format = FormatCatalog.Find(preset.FormatId)
            ?? throw new InvalidOperationException("This output format is no longer available.");
        var reusable = preset with { Name = preset.Name.Trim(), Options = SavedPreset.ReusableOptions(preset.Options) };
        if (reusable.UnsupportedOption(format) is { } issue) throw new InvalidOperationException(issue);
        return reusable;
    }

    private void Change(Action<List<SavedPreset>> change)
    {
        if (LoadError is not null) throw new InvalidOperationException(LoadError);
        var updated = presets.ToList();
        change(updated);
        var directory = Path.GetDirectoryName(Path.GetFullPath(filePath))!;
        Directory.CreateDirectory(directory);
        var temp = filePath + ".tmp";
        try
        {
            File.WriteAllText(temp, JsonSerializer.Serialize(updated, JsonOptions));
            File.Move(temp, filePath, overwrite: true);
        }
        finally
        {
            if (File.Exists(temp)) File.Delete(temp);
        }
        presets.Clear();
        presets.AddRange(updated);
    }

    private static int Find(List<SavedPreset> list, string id)
    {
        var index = list.FindIndex(p => p.Id == id);
        return index >= 0 ? index : throw new InvalidOperationException("This preset no longer exists.");
    }

    private static void ValidateName(List<SavedPreset> list, string name, string? exceptId)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new InvalidOperationException("Enter a preset name.");
        if (list.Any(p => p.Id != exceptId && string.Equals(p.Name.Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("A saved preset with this name already exists. Rename it or explicitly replace it.");
    }
}
