using LocalMorph.Core.Formats;
using LocalMorph.Core.Jobs;
using LocalMorph.Core.Tools;
using Xunit;

namespace LocalMorph.Core.Tests;

[Collection(nameof(FfmpegIntegrationCollection))]
public sealed class SavedPresetTests : IDisposable
{
    private readonly string root = Fixture.Root;
    public void Dispose() => Directory.Delete(root, true);

    [Fact]
    public void Round_trip_omits_file_specific_settings_and_requires_explicit_changes()
    {
        var path = Path.Combine(root, "presets.json");
        var store = new SavedPresetStore(path);
        var source = Entry(new ConversionOptions
        {
            AudioBitrateKbps = 96, Channels = ChannelMode.Mono, SampleRate = 44100,
            TrimStartSeconds = 12, TrimEndSeconds = 30, FrameTimeSeconds = 4,
            AudioTrack = 2, SubtitleTrack = 1,
            ReplacementAudioPath = "/private/replacement.wav", ExternalSubtitlePath = "/private/captions.srt",
            LoudnessMeasurements = [new(0, -16, -1, 4, -26, 0)]
        });
        var preset = SavedPreset.FromHistory("Podcast clips", source);
        store.Add(preset);

        var json = File.ReadAllText(path);
        Assert.DoesNotContain("/private", json);
        Assert.DoesNotContain("TrimStartSeconds", json);
        Assert.DoesNotContain("AudioTrack\"", json);
        Assert.DoesNotContain("FrameTimeSeconds", json);
        var loaded = Assert.Single(new SavedPresetStore(path).Presets);
        Assert.Equal(96, loaded.Options.AudioBitrateKbps);
        Assert.Equal(ChannelMode.Mono, loaded.Options.Channels);
        Assert.Null(loaded.Options.TrimEndSeconds);
        Assert.Null(loaded.Options.SubtitleTrack);
        Assert.Throws<InvalidOperationException>(() => store.Add(SavedPreset.FromHistory("podcast CLIPS", source)));
        store.Rename(preset.Id, "Voice");
        store.Replace(preset.Id, Entry(new ConversionOptions { AudioBitrateKbps = 128 }));
        loaded = Assert.Single(new SavedPresetStore(path).Presets);
        Assert.Equal("Voice", loaded.Name);
        Assert.Equal(preset.Id, loaded.Id);
        Assert.Equal(128, loaded.Options.AudioBitrateKbps);
        store.Remove(preset.Id);
        Assert.Empty(new SavedPresetStore(path).Presets);
    }

    [Fact]
    public void Failed_and_legacy_history_cannot_be_saved()
    {
        Assert.Throws<InvalidOperationException>(() => SavedPreset.FromHistory("Failed", Entry(new()) with { State = JobState.Failed }));
        Assert.Throws<InvalidOperationException>(() => SavedPreset.FromHistory("Legacy", Entry(new()) with { Options = null }));
    }

    [Fact]
    public void History_settings_inapplicable_to_output_are_normalized()
    {
        var oldVideoSettings = new ConversionOptions
        {
            Quality = 90,
            TargetHeight = 1080,
            FrameRate = 60,
            Speed = EncodingSpeed.Quality
        };
        var path = Path.Combine(root, "presets.json");
        var store = new SavedPresetStore(path);
        var video = SavedPreset.FromHistory("Clips", Entry(oldVideoSettings) with { FormatId = "mp4-h264" });
        store.Add(video);
        Assert.Equal(90, video.Options.Quality);
        var audio = Entry(oldVideoSettings with { AudioBitrateKbps = 96 });
        store.Replace(video.Id, audio);
        var preset = Assert.Single(new SavedPresetStore(path).Presets);

        Assert.Equal(SavedPreset.FromHistory("MP3", audio).Options, preset.Options);
        Assert.Equal("mp3", preset.FormatId);
        Assert.Equal(96, preset.Options.AudioBitrateKbps);
        Assert.Equal(80, preset.Options.Quality);
        Assert.Null(preset.Options.TargetHeight);
        Assert.Null(preset.Options.FrameRate);
        Assert.Equal(EncodingSpeed.Balanced, preset.Options.Speed);
        Assert.Null(preset.UnsupportedOption(TestData.Format(preset.FormatId)));
        Assert.Contains("Quality", (preset with { Options = oldVideoSettings }).UnsupportedOption(TestData.Format("mp3")));
    }

    [Fact]
    public void Burn_in_is_preserved_even_when_the_container_cannot_keep_subtitle_tracks()
    {
        var source = Entry(new() { Subtitles = SubtitleMode.BurnIn, SubtitleTrack = 1 }) with { FormatId = "gif" };
        var preset = SavedPreset.FromHistory("Captioned GIF", source);

        Assert.Equal(SubtitleMode.BurnIn, preset.Options.Subtitles);
        Assert.Null(preset.Options.SubtitleTrack);
        Assert.Null(preset.UnsupportedOption(TestData.Format("gif")));
    }

    [Fact]
    public void Muted_webm_drops_hidden_audio_settings_before_opus_validation()
    {
        var source = Entry(new() { RemoveAudio = true, SampleRate = 44100, KeepAllAudioTracks = true }) with { FormatId = "webm-av1" };
        var preset = SavedPreset.FromHistory("Silent", source);

        Assert.Equal(new ConversionOptions { RemoveAudio = true }, preset.Options);
        Assert.Null(preset.UnsupportedOption(TestData.Format("webm-av1")));
    }

    [Fact]
    public void Opus_presets_reject_rates_the_encoder_would_replace()
    {
        var opus = SavedPreset.FromHistory("Opus", Entry(new ConversionOptions { SampleRate = 44100 }) with { FormatId = "opus" });
        var webm = SavedPreset.FromHistory("WebM", Entry(new ConversionOptions { SampleRate = 44100 }) with { FormatId = "webm-vp9" });
        var supported = SavedPreset.FromHistory("Opus 48k", Entry(new ConversionOptions { SampleRate = 48000 }) with { FormatId = "opus" });

        Assert.Contains("Opus", opus.UnsupportedOption(TestData.Format("opus")));
        Assert.Contains("Opus", webm.UnsupportedOption(TestData.Format("webm-vp9")));
        Assert.Null(supported.UnsupportedOption(TestData.Format("opus")));
    }

    [Theory]
    [InlineData("opus")]
    [InlineData("webm-av1")]
    [InlineData("webm-vp9")]
    public void Unsupported_opus_rate_cannot_replace_a_working_preset(string formatId)
    {
        var path = Path.Combine(root, "presets.json");
        var store = new SavedPresetStore(path);
        var original = SavedPreset.FromHistory("Voice", Entry(new() { SampleRate = 44100 }));
        store.Add(original);
        var invalid = Entry(original.Options) with { FormatId = formatId };

        Assert.Contains("Opus", Assert.Throws<InvalidOperationException>(() =>
            store.Add(SavedPreset.FromHistory("Invalid", invalid))).Message);
        Assert.Contains("Opus", Assert.Throws<InvalidOperationException>(() => store.Replace(original.Id, invalid)).Message);
        Assert.Equal(original, Assert.Single(store.Presets));
        Assert.Equal(original, Assert.Single(new SavedPresetStore(path).Presets));
    }

    [Fact]
    public void Target_size_formatting_preserves_full_precision()
    {
        var path = Path.Combine(root, "presets.json");
        var source = Entry(new() { TargetSizeMegabytes = 25.1234 }) with { FormatId = "mp4-h264" };
        new SavedPresetStore(path).Add(SavedPreset.FromHistory("Small", source));
        var loaded = Assert.Single(new SavedPresetStore(path).Presets);
        var text = ConversionOptions.FormatTargetSize(loaded.Options.TargetSizeMegabytes!.Value);

        var parsed = double.Parse(text, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture);
        Assert.Equal(source.Options, loaded.Options with { TargetSizeMegabytes = parsed });
    }

    [Fact]
    public void Corrupt_or_future_data_is_not_overwritten()
    {
        var path = Path.Combine(root, "presets.json");
        const string json = """[{"Id":"id","Name":"Future","FormatId":"mp3","Options":{"FutureOption":true}}]""";
        File.WriteAllText(path, json);
        var store = new SavedPresetStore(path);
        Assert.NotNull(store.LoadError);
        Assert.Throws<InvalidOperationException>(() => store.Add(SavedPreset.FromHistory("New", Entry(new()))));
        Assert.Equal(json, File.ReadAllText(path));
    }

    [Fact]
    public void Failed_write_keeps_previous_memory_and_disk()
    {
        var path = Path.Combine(root, "presets.json");
        var store = new SavedPresetStore(path);
        store.Add(SavedPreset.FromHistory("Original", Entry(new())));
        var before = File.ReadAllText(path);
        Directory.CreateDirectory(path + ".tmp");
        var error = Record.Exception(() => store.Rename(store.Presets[0].Id, "New"));
        Assert.True(error is IOException or UnauthorizedAccessException);
        Assert.Equal("Original", Assert.Single(store.Presets).Name);
        Assert.Equal(before, File.ReadAllText(path));
    }

    [Fact]
    public void Unsupported_options_incompatible_sources_and_missing_codec_are_visible()
    {
        var preset = SavedPreset.FromHistory("Podcast", Entry(new ConversionOptions { AudioBitrateKbps = 96, Channels = ChannelMode.Mono }));
        var format = TestData.Format(preset.FormatId);
        Assert.Null(preset.UnsupportedOption(format));
        Assert.Contains("Video filters", (preset with { Options = preset.Options with { FlipHorizontal = true } }).UnsupportedOption(format));
        var image = TestData.Image(Path.Combine(root, "image.png"));
        var plan = BatchPlanner.Prepare([new(image, preset.Options)], format, new(), TestData.Tools(), root, "-out", OverwritePolicy.Rename, [image.Path]);
        Assert.Equal(0, plan.RunnableCount);
        Assert.Contains("does not apply", plan.Entries[0].Issue);
        var missingCodec = new FfmpegCapabilities(new HashSet<string> { "aac" }, new HashSet<string>(), [], "test");
        var audio = TestData.Audio(Path.Combine(root, "audio.wav"));
        plan = BatchPlanner.Prepare([new(audio, preset.Options)], format, new(), TestData.Tools(missingCodec), root, "-out", OverwritePolicy.Rename, [audio.Path]);
        Assert.Equal(0, plan.RunnableCount);
        Assert.NotNull(plan.Entries[0].Issue);
    }

    [FfmpegFact]
    public async Task Saved_podcast_clips_converts_new_files_without_reusing_old_trim()
    {
        var oldInput = await Fixture.MakeAudioAsync(root, "old.wav", 2);
        var options = Presets.All.Single(p => p.Id == "podcast").Options with { TrimStartSeconds = 0.5, TrimEndSeconds = 1.5 };
        var original = await Fixture.ConvertAsync(oldInput, "mp3", options);
        Assert.Equal(JobState.Completed, original.State);
        var store = new SavedPresetStore(Path.Combine(root, "presets.json"));
        store.Add(SavedPreset.FromHistory("Podcast clips", Entry(original.RequestedOptions)));
        var saved = Assert.Single(new SavedPresetStore(Path.Combine(root, "presets.json")).Presets);
        foreach (var name in new[] { "new-one.wav", "new-two.wav" })
        {
            var input = await Fixture.MakeAudioAsync(root, name, 2);
            var source = await SourceInspector.InspectAsync(input, Fixture.Inventory.Value);
            var plan = BatchPlanner.Prepare([new(source, saved.Options)], TestData.Format(saved.FormatId), new(),
                Fixture.Inventory.Value, root, "-out", OverwritePolicy.Rename, [input]);
            Assert.Equal(1, plan.RunnableCount);
            var job = await Fixture.ConvertAsync(input, saved.FormatId, saved.Options);
            Assert.Equal(JobState.Completed, job.State);
            var result = await SourceInspector.InspectAsync(job.OutputPath, Fixture.Inventory.Value);
            Assert.True(result.DurationSeconds > 1.8);
            Assert.Equal(1, result.Media!.Channels);
            Assert.Equal(44100, result.Media.SampleRate);
        }
    }

    private static HistoryEntry Entry(ConversionOptions options) =>
        new(DateTimeOffset.UtcNow, "/private/source.wav", "/private/result.mp3", "mp3", "MP3", 20, 10, 1, "Ffmpeg", Options: options);
}
